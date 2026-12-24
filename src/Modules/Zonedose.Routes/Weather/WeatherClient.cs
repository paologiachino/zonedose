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
    /// <summary>Three places take a few KB.</summary>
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
        _http.Timeout = _options.Timeout;
        _http.MaxResponseContentBufferSize = MaxResponseBytes;
        _logger = logger;
    }

    /// <summary>Whether this installation has a weather service.</summary>
    public bool IsConfigured => _options.Address is not null;

    /// <summary>The conditions near each place, in the same order.</summary>
    /// <exception cref="WeatherUnavailableException">There is no usable answer.</exception>
    public async Task<WeatherAnswer> ConditionsAsync(IReadOnlyList<RoutePlace> places, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_options.Address!, "api/v1/conditions"))
        {
            Content = JsonContent.Create(new Question([.. places.Select(p => new QuestionPoint(p.Latitude, p.Longitude, p.ElevationMeters))]), options: Json),
        };
        request.Headers.Accept.ParseAdd("application/json");
        try
        {
            using var response = await _http.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                throw Unavailable($"answered {(int)response.StatusCode}");
            }
            var answer = JsonSerializer.Deserialize<WeatherAnswer>(await response.Content.ReadAsByteArrayAsync(ct), Json);
            // Paired with the places by position: with another number, a value could be shown at the wrong one
            return answer is not null && answer.Points.Count == places.Count && answer.Points.All(p => p is not null)
                ? answer
                : throw Unavailable("gave an incomplete answer");
        }
        catch (Exception exception) when (exception is HttpRequestException or JsonException
            || (exception is TaskCanceledException && !ct.IsCancellationRequested))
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
