using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace Zonedose.Places.OpenStreetMap;

/// <summary>A place of OpenStreetMap; <c>Ref</c> is like node/123.</summary>
public sealed record OsmPlace(string Ref, string Kind, string Name, double Longitude, double Latitude, double? AltitudeMeters);

/// <summary>The server did not answer, or not with the whole of what was asked.</summary>
public sealed class PlacesUnavailableException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Asks an Overpass server for the places of the whole area, once a month. The question is
/// always the same and has only area and kinds: nothing about this installation or its people.
/// </summary>
public sealed class OverpassClient : IDisposable
{
    private const long MaxResponseBytes = 32 * 1024 * 1024;

    /// <summary>South, west, north, east: the Aosta Valley, most of Piedmont, western Liguria and Lombardy, nearby Switzerland and France.</summary>
    private const string Area = "(44.0,6.6,46.6,9.3)";

    /// <summary>"center": for a hut or a lake drawn as an outline, one point.</summary>
    private const string Question = $"""
        [out:json][timeout:120];
        (
        nwr["tourism"~"^(alpine_hut|wilderness_hut)$"]["name"]{Area};
        node["natural"~"^(peak|saddle)$"]["name"]{Area};
        node["mountain_pass"="yes"]["name"]{Area};
        nwr["natural"="water"]["water"="lake"]["name"]{Area};
        );
        out center tags;
        """;

    private readonly PlacesOptions _options;
    private readonly HttpClient _http;

    public OverpassClient(IOptions<PlacesOptions> options)
    {
        _options = options.Value;
        _http = _options.Handler is null
            ? new HttpClient(new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                UseProxy = false,
                ActivityHeadersPropagator = null,
                AutomaticDecompression = System.Net.DecompressionMethods.All,
            })
            : new HttpClient(_options.Handler, disposeHandler: false);
        _http.Timeout = _options.Timeout;
        _http.MaxResponseContentBufferSize = MaxResponseBytes;
    }

    /// <summary>Whether this installation has a server to ask.</summary>
    public bool IsConfigured => _options.Address is not null;

    /// <summary>All the places with a name, each once.</summary>
    /// <exception cref="PlacesUnavailableException">There is no answer, or not a whole one.</exception>
    public async Task<IReadOnlyList<OsmPlace>> PlacesAsync(CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_options.Address!, "interpreter"))
        {
            Content = new FormUrlEncodedContent([new("data", Question)]),
        };
        request.Headers.Accept.ParseAdd("application/json");
        // The server refuses those who say nothing at all
        request.Headers.UserAgent.Add(new ProductInfoHeaderValue("monthly-places-copy", "1.0"));
        try
        {
            using var response = await _http.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                throw new PlacesUnavailableException($"answered {(int)response.StatusCode}");
            }
            using var answer = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
            var root = answer.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("elements", out var elements) || elements.ValueKind != JsonValueKind.Array)
            {
                throw new PlacesUnavailableException("gave no list of places");
            }
            // Out of time or memory it answers 200, with what it had and this
            if (root.TryGetProperty("remark", out _))
            {
                throw new PlacesUnavailableException("gave only a part of the places");
            }
            return [.. elements.EnumerateArray().Select(Read).OfType<OsmPlace>().DistinctBy(p => p.Ref)];
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException
            || (exception is OperationCanceledException && !ct.IsCancellationRequested))
        {
            throw new PlacesUnavailableException($"gave no usable answer ({exception.GetType().Name})", exception);
        }
    }

    /// <summary>What people write as <c>ele</c>, when it is plainly a number of metres.</summary>
    public static double? Altitude(string? written)
    {
        var number = written?.Trim() ?? "";
        if (number.EndsWith('m'))
        {
            number = number[..^1].TrimEnd();
        }
        return double.TryParse(number, NumberStyles.AllowDecimalPoint | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var meters)
            && PoiRules.IsAltitude(meters) ? meters : null;
    }

    /// <summary>The place an element is; null when it is none we want.</summary>
    private static OsmPlace? Read(JsonElement element)
    {
        if (element.ValueKind != JsonValueKind.Object
            || !element.TryGetProperty("tags", out var tags) || tags.ValueKind != JsonValueKind.Object
            || !element.TryGetProperty("id", out var id) || !id.TryGetInt64(out var number)
            || Text(element, "type") is not { } type
            || KindOf(tags) is not { } kind || PoiRules.Name(Text(tags, "name")) is not { } name)
        {
            return null;
        }
        var at = element.TryGetProperty("center", out var center) && center.ValueKind == JsonValueKind.Object ? center : element;
        var reference = string.Create(CultureInfo.InvariantCulture, $"{type}/{number}");
        return Number(at, "lon") is { } longitude && Number(at, "lat") is { } latitude
            && PoiRules.IsPlace(longitude, latitude) && PoiRules.IsOsmRef(reference)
            ? new OsmPlace(reference, kind, name, longitude, latitude, Altitude(Text(tags, "ele")))
            : null;
    }

    private static string? KindOf(JsonElement tags) =>
        Text(tags, "tourism") is "alpine_hut" or "wilderness_hut" ? "hut"
        : Text(tags, "natural") is "saddle" || Text(tags, "mountain_pass") is "yes" ? "pass"
        : Text(tags, "natural") is "peak" ? "peak"
        : Text(tags, "natural") is "water" && Text(tags, "water") is "lake" ? "lake"
        : null;

    private static string? Text(JsonElement of, string name) =>
        of.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static double? Number(JsonElement of, string name) =>
        of.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) ? number : null;

    public void Dispose() => _http.Dispose();
}
