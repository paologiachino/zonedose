using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Zonedose.Routes.Planning;

/// <summary>The way between two points; the arrays are aligned, and an altitude can be missing.</summary>
public sealed record RouteLeg(double[] Longitudes, double[] Latitudes, double?[] AltitudesMeters);

/// <summary>The engine answered that there is no way, or that it has no data there.</summary>
public sealed class NoWayException(bool outsideArea)
    : Exception(outsideArea ? "The routing engine has no data there" : "The routing engine found no way")
{
    public bool OutsideArea { get; } = outsideArea;
}

/// <summary>The engine did not answer, or not as expected. The message never has the points.</summary>
public sealed class RoutingUnavailableException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Asks BRouter for the way between two points. They are a person's, often their home: they
/// go in the body, since the engine logs the address of a request, with nothing that says whose
/// they are, and never in our logs.
/// </summary>
public sealed class RoutingClient : IDisposable
{
    /// <summary>The engine describes every stretch of road: 100 km take about 1 MB.</summary>
    private const long MaxResponseBytes = 8 * 1024 * 1024;

    /// <summary>What it says when it gave up, and not when there is no way: another try can go well.</summary>
    private static readonly string[] GaveUp = ["timeout", "killed", "memory limit"];

    private readonly RoutingOptions _options;
    private readonly HttpClient _http;
    private readonly ILogger<RoutingClient> _logger;

    public RoutingClient(IOptions<RoutingOptions> options, ILogger<RoutingClient> logger)
    {
        _options = options.Value;
        _http = _options.Handler is null
            ? new HttpClient(new SocketsHttpHandler
            {
                // The points go to this address only
                AllowAutoRedirect = false,
                UseCookies = false,
                UseProxy = false,
                ActivityHeadersPropagator = null,
                PooledConnectionLifetime = TimeSpan.FromMinutes(15),
            })
            : new HttpClient(_options.Handler, disposeHandler: false);
        _http.Timeout = _options.Timeout;
        _http.MaxResponseContentBufferSize = MaxResponseBytes;
        _logger = logger;
    }

    /// <summary>Whether this installation has an engine.</summary>
    public bool IsConfigured => _options.Address is not null;

    /// <exception cref="NoWayException">There is no way, or no data.</exception>
    /// <exception cref="RoutingUnavailableException">There is no usable answer.</exception>
    public async Task<RouteLeg> LegAsync(
        (double Longitude, double Latitude) from, (double Longitude, double Latitude) to, string profile, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_options.Address!, "brouter"))
        {
            Content = new FormUrlEncodedContent(
            [
                new("lonlats", $"{Written(from)}|{Written(to)}"),
                new("profile", profile),
                new("alternativeidx", "0"),
                new("format", "geojson"),
            ]),
        };
        request.Headers.Accept.ParseAdd("*/*");
        try
        {
            using var response = await _http.SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.BadRequest)
            {
                var reason = await response.Content.ReadAsStringAsync(ct);
                throw GaveUp.Any(words => reason.Contains(words, StringComparison.OrdinalIgnoreCase))
                    ? Unavailable("gave up")
                    : new NoWayException(outsideArea: reason.StartsWith("datafile ", StringComparison.Ordinal));
            }
            if (!response.IsSuccessStatusCode)
            {
                throw Unavailable($"answered {(int)response.StatusCode}");
            }
            using var answer = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
            return Read(answer.RootElement) ?? throw Unavailable("gave no usable line");
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException
            || (exception is OperationCanceledException && !ct.IsCancellationRequested))
        {
            throw Unavailable($"gave no usable answer ({exception.GetType().Name})", exception);
        }
    }

    /// <summary>As the engine reads it: its precision is six decimals, about 10 cm.</summary>
    public static string Written((double Longitude, double Latitude) point) =>
        string.Create(CultureInfo.InvariantCulture, $"{point.Longitude:F6},{point.Latitude:F6}");

    /// <summary>The line of a GeoJSON answer; null if it is not one.</summary>
    private static RouteLeg? Read(JsonElement answer)
    {
        if (answer.ValueKind != JsonValueKind.Object
            || !answer.TryGetProperty("features", out var features) || features.ValueKind != JsonValueKind.Array || features.GetArrayLength() == 0
            || features[0].ValueKind != JsonValueKind.Object
            || !features[0].TryGetProperty("geometry", out var geometry) || geometry.ValueKind != JsonValueKind.Object
            || !geometry.TryGetProperty("coordinates", out var line) || line.ValueKind != JsonValueKind.Array || line.GetArrayLength() < 2)
        {
            return null;
        }
        var (longitudes, latitudes, altitudes) = (new List<double>(), new List<double>(), new List<double?>());
        foreach (var point in line.EnumerateArray())
        {
            if (point.ValueKind != JsonValueKind.Array || point.GetArrayLength() < 2
                || Number(point[0]) is not { } longitude || Number(point[1]) is not { } latitude
                || !DrawnPlace.IsValid(longitude, latitude))
            {
                return null;
            }
            longitudes.Add(longitude);
            latitudes.Add(latitude);
            altitudes.Add(point.GetArrayLength() > 2 ? DrawnPlace.Altitude(Number(point[2])) : null);
        }
        return new RouteLeg([.. longitudes], [.. latitudes], [.. altitudes]);
    }

    private static double? Number(JsonElement value) =>
        value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) && double.IsFinite(number) ? number : null;

    private RoutingUnavailableException Unavailable(string reason, Exception? inner = null)
    {
        // Only the kind of failure: the details could quote the points
        _logger.LogWarning("The routing engine {Reason}", reason);
        return new RoutingUnavailableException($"The routing engine {reason}", inner);
    }

    public void Dispose() => _http.Dispose();
}
