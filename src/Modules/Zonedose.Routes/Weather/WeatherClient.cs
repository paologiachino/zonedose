using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Zonedose.Routes.Weather;

/// <summary>The service did not answer, or not as expected. The message never has the places.</summary>
public sealed class WeatherUnavailableException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Asks meteo-vda for the conditions near some places. They are part of a person's
/// route: they go in the body, with nothing that says whose they are, and never in the logs.
/// </summary>
public sealed class WeatherClient : IDisposable
{
    /// <summary>Three places take a few KB, all the stations of the region about 40.</summary>
    private const long MaxResponseBytes = 256 * 1024;

    /// <summary>What is missing or null where a value is due is an error, not a default.</summary>
    private static readonly JsonSerializerOptions Json = new()
    {
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new FiniteNumber() },
    };

    private readonly WeatherOptions _options;
    private readonly HttpClient _http;
    private readonly ILogger<WeatherClient> _logger;

    public WeatherClient(IOptions<WeatherOptions> options, ILogger<WeatherClient> logger)
    {
        _options = options.Value;
        _http = _options.Handler is null
            ? new HttpClient(new SocketsHttpHandler
            {
                // The places go to this address only
                AllowAutoRedirect = false,
                UseCookies = false,
                UseProxy = false,
                ActivityHeadersPropagator = null,
                PooledConnectionLifetime = TimeSpan.FromMinutes(15),
            })
            : new HttpClient(_options.Handler, disposeHandler: false);
        // Each question has its own
        _http.Timeout = System.Threading.Timeout.InfiniteTimeSpan;
        _http.MaxResponseContentBufferSize = MaxResponseBytes;
        _logger = logger;
    }

    /// <summary>Whether this installation has a weather service.</summary>
    public bool IsConfigured => _options.Address is not null;

    /// <summary>The service's website, for the links of the page; null without one.</summary>
    public Uri? Site => _options.Site;

    /// <summary>The conditions near each place, in the same order.</summary>
    /// <exception cref="WeatherUnavailableException">There is no usable answer.</exception>
    public async Task<WeatherAnswer> ConditionsAsync(IReadOnlyList<RoutePlace> places, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_options.Address!, "api/v1/conditions"))
        {
            Content = JsonContent.Create(new Question([.. places.Select(p => new QuestionPoint(p.Latitude, p.Longitude, p.ElevationMeters))]), options: Json),
        };
        return await SendAsync(request, _options.Timeout, async (response, limited) =>
        {
            var answer = await AnswerAsync<WeatherAnswer>(response, limited);
            // Paired with the places by position: with another number, a value could be shown at the wrong one
            return answer.Points.Count == places.Count && answer.Points.All(p => p is not null)
                ? answer
                : throw Unavailable("gave an incomplete answer");
        }, ct);
    }

    /// <summary>Every station with what it measured last. Nothing is sent: the question is the same for everyone.</summary>
    /// <exception cref="WeatherUnavailableException">There is no usable answer.</exception>
    public async Task<StationsOut> StationsAsync(CancellationToken ct)
    {
        var stations = GetAsync<StationsAnswer>("api/v1/stations", a => a.Stations.All(s => s is not null), ct);
        var latest = GetAsync<LatestAnswer>("api/v1/stations/latest", a => a.Stations.All(s => s?.Values.All(v => v is not null) == true), ct);
        // Both, also when the first fails: no question is left without who waits for it
        await Task.WhenAll(stations, latest);
        return StationsOut.Of(await stations, await latest, Site);
    }

    /// <summary>Every webcam with a place. Nothing is sent, as for the stations; no picture comes with them.</summary>
    /// <exception cref="WeatherUnavailableException">There is no usable answer.</exception>
    public async Task<WebcamsOut> WebcamsAsync(CancellationToken ct) =>
        WebcamsOut.Of(await GetAsync<WebcamsAnswer>("api/v1/webcams", a => a.Webcams.All(w => w is not null), ct));

    /// <summary>
    /// Has a station read from the source now, which can take some seconds. Without a reading,
    /// the status says why: 404 no such station, 429 too many read in the last hour.
    /// </summary>
    /// <exception cref="WeatherUnavailableException">It was not read, or there is no usable answer.</exception>
    public async Task<(HttpStatusCode Status, StationReading? Reading)> ReadStationAsync(int station, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_options.Address!, $"api/v1/stations/{station}/read"));
        return await SendAsync(request, _options.ReadingTimeout, async (response, limited) =>
            response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.TooManyRequests
                ? (response.StatusCode, null)
                : (HttpStatusCode.OK, (StationReading?)await AnswerAsync<StationReading>(response, limited)), ct);
    }

    private async Task<T> GetAsync<T>(string path, Func<T, bool> whole, CancellationToken ct)
        where T : class
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri(_options.Address!, path));
        return await SendAsync(request, _options.Timeout, async (response, limited) =>
            await AnswerAsync<T>(response, limited) is var answer && whole(answer) ? answer : throw Unavailable("gave an incomplete answer"), ct);
    }

    private async Task<T> AnswerAsync<T>(HttpResponseMessage response, CancellationToken ct)
        where T : class =>
        response.IsSuccessStatusCode
            ? JsonSerializer.Deserialize<T>(await response.Content.ReadAsByteArrayAsync(ct), Json) ?? throw Unavailable("gave an empty answer")
            : throw Unavailable($"answered {(int)response.StatusCode}");

    private async Task<T> SendAsync<T>(
        HttpRequestMessage request, TimeSpan timeout, Func<HttpResponseMessage, CancellationToken, Task<T>> read, CancellationToken ct)
    {
        request.Headers.Accept.ParseAdd("application/json");
        using var limited = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limited.CancelAfter(timeout);
        try
        {
            using var response = await _http.SendAsync(request, limited.Token);
            return await read(response, limited.Token);
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException
            || (exception is OperationCanceledException && !ct.IsCancellationRequested))
        {
            throw Unavailable($"gave no usable answer ({exception.GetType().Name})", exception);
        }
    }

    private WeatherUnavailableException Unavailable(string reason, Exception? inner = null)
    {
        // Only the kind of failure: the details could quote the answer
        _logger.LogWarning("The weather service {Reason}", reason);
        return new WeatherUnavailableException($"The weather service {reason}", inner);
    }

    public void Dispose() => _http.Dispose();

    /// <summary>1e999 is valid JSON and is read as infinity, which could not be written in the answer to the page.</summary>
    private sealed class FiniteNumber : JsonConverter<double>
    {
        public override double Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
            reader.TokenType == JsonTokenType.Number && reader.TryGetDouble(out var value) && double.IsFinite(value)
                ? value
                : throw new JsonException("Not a finite number");

        public override void Write(Utf8JsonWriter writer, double value, JsonSerializerOptions options) => writer.WriteNumberValue(value);
    }

    private sealed record Question([property: JsonPropertyName("points")] IReadOnlyList<QuestionPoint> Points);

    private sealed record QuestionPoint(
        [property: JsonPropertyName("lat")] double Latitude,
        [property: JsonPropertyName("lon")] double Longitude,
        [property: JsonPropertyName("elevation")] double? ElevationMeters);
}
