using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Zonedose.Garmin.Api;

/// <summary>
/// The Garmin Connect Personal API, as Garmin's own Python client calls it
/// (github.com/garmin/connect-personal-api-python):
///
/// <list type="number">
/// <item>the user's personal API key buys a bearer token, valid 24 hours, with
/// <c>POST /personalapitoken-service/personal-api/personal-api-key/token</c> and
/// <c>Authorization: ApiKey &lt;key&gt;</c>; the answer is the token as plain text;</item>
/// <item>the token reads the user's data, here the activity list.</item>
/// </list>
///
/// Neither the key nor the token is ever logged or put in an exception message.
/// The token is not cached: a sync asks for a new one, so no credential stays in
/// memory between syncs.
/// </summary>
public sealed class GarminClient : IDisposable
{
    public const string TokenPath = "personalapitoken-service/personal-api/personal-api-key/token";
    public const string ActivitiesPath = "activitylist-service/activities/search/activities";
    public const string DownloadPath = "download-service/files/activity/";

    /// <summary>Largest answer read into memory: a zipped FIT file is far smaller.</summary>
    public const long MaxResponseBytes = 64L * 1024 * 1024;

    private readonly HttpClient _http;
    private readonly ILogger<GarminClient> _logger;

    public GarminClient(IOptions<GarminOptions> options, ILogger<GarminClient> logger)
    {
        var o = options.Value;
        _http = o.Handler is null
            ? new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(15) })
            : new HttpClient(o.Handler, disposeHandler: false);
        _http.BaseAddress = o.BaseAddress;
        _http.Timeout = o.Timeout;
        _http.MaxResponseContentBufferSize = MaxResponseBytes;
        _logger = logger;
    }

    /// <summary>Exchanges the personal API key for a bearer token; also how a key is checked.</summary>
    public async Task<string> GetAccessTokenAsync(string apiKey, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, TokenPath);
        request.Headers.Authorization = new AuthenticationHeaderValue("ApiKey", apiKey);
        request.Headers.Accept.ParseAdd("*/*");
        using var response = await SendAsync(request, "token", ct);
        var token = (await response.Content.ReadAsStringAsync(ct)).Trim();
        if (token.Length == 0)
        {
            throw new GarminUnavailableException("Garmin answered the token request without a token");
        }
        return token;
    }

    /// <summary>
    /// One page of the user's activities, newest first. <paramref name="start"/> is
    /// the offset; <paramref name="since"/>, if given, is the earliest local start date.
    /// </summary>
    public async Task<IReadOnlyList<GarminActivity>> SearchActivitiesAsync(
        string token, int start, int limit, DateOnly? since, CancellationToken ct)
    {
        var query = $"?start={start}&limit={limit}&sortOrder=desc";
        if (since is { } date)
        {
            query += "&startDate=" + date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }
        using var request = new HttpRequestMessage(HttpMethod.Get, ActivitiesPath + query);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.Accept.ParseAdd("application/json");
        using var response = await SendAsync(request, "activities", ct);
        try
        {
            using var json = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            return [.. json.RootElement.EnumerateArray().Select(Parse)];
        }
        catch (Exception exception) when (exception is JsonException or InvalidOperationException or FormatException or KeyNotFoundException)
        {
            throw new GarminUnavailableException("Garmin's activity list could not be read", exception);
        }
    }

    /// <summary>
    /// The original file of an activity, as Garmin stores it: a zip with the FIT
    /// file the watch recorded. Null if Garmin has no file for it (404).
    /// </summary>
    public async Task<byte[]?> DownloadActivityAsync(string token, long activityId, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, DownloadPath + activityId.ToString(CultureInfo.InvariantCulture));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.Accept.ParseAdd("application/zip, application/x-zip-compressed, application/octet-stream");
        using var response = await SendAsync(request, "download", ct, notFoundIsNull: true);
        if (response is null)
        {
            return null;
        }
        var bytes = await response.Content.ReadAsByteArrayAsync(ct);
        return bytes.Length == 0 ? null : bytes;
    }

    /// <summary>
    /// Any read of the user's data, as JSON. Null when Garmin has nothing (404,
    /// or an empty answer).
    /// </summary>
    public async Task<JsonDocument?> GetJsonAsync(string token, string pathAndQuery, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, pathAndQuery);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.Accept.ParseAdd("application/json");
        using var response = await SendAsync(request, "data", ct, notFoundIsNull: true);
        if (response is null)
        {
            return null;
        }
        var bytes = await response.Content.ReadAsByteArrayAsync(ct);
        if (bytes.Length == 0)
        {
            return null;
        }
        try
        {
            return JsonDocument.Parse(bytes);
        }
        catch (JsonException exception)
        {
            throw new GarminUnavailableException("Garmin's answer could not be read", exception);
        }
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, string what, CancellationToken ct) =>
        (await SendAsync(request, what, ct, notFoundIsNull: false))!;

    private async Task<HttpResponseMessage?> SendAsync(HttpRequestMessage request, string what, CancellationToken ct, bool notFoundIsNull)
    {
        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, ct);
        }
        catch (Exception exception) when (exception is HttpRequestException || (exception is TaskCanceledException && !ct.IsCancellationRequested))
        {
            _logger.LogWarning("Garmin {Request} request failed: {Error}", what, exception.GetType().Name);
            throw new GarminUnavailableException("Garmin did not answer", exception);
        }
        if (response.IsSuccessStatusCode)
        {
            return response;
        }
        var status = response.StatusCode;
        response.Dispose();
        if (notFoundIsNull && status == HttpStatusCode.NotFound)
        {
            return null;
        }
        // The body is not read: it is Garmin's, and could echo what was sent
        _logger.LogWarning("Garmin {Request} request answered {Status}", what, (int)status);
        throw status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden
            ? new GarminKeyRejectedException("Garmin refused the key: it may be wrong, expired or revoked")
            : new GarminUnavailableException($"Garmin answered {(int)status}");
    }

    private static GarminActivity Parse(JsonElement a) => new(
        a.GetProperty("activityId").GetInt64(),
        String(a, "activityName"),
        a.TryGetProperty("activityType", out var type) && type.ValueKind == JsonValueKind.Object ? String(type, "typeKey") : null,
        // "yyyy-MM-dd HH:mm:ss", no offset: startTimeGMT is UTC, startTimeLocal the watch's local time
        new DateTimeOffset(DateTime.SpecifyKind(Time(a, "startTimeGMT") ?? throw new FormatException("startTimeGMT missing"), DateTimeKind.Utc)),
        Time(a, "startTimeLocal"),
        Number(a, "duration"),
        Number(a, "distance"),
        Number(a, "elevationGain"),
        Number(a, "averageHR"),
        Number(a, "maxHR"),
        Number(a, "calories"),
        Number(a, "startLatitude"),
        Number(a, "startLongitude"),
        a.Clone());

    private static string? String(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static double? Number(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    private static DateTime? Time(JsonElement e, string name) =>
        String(e, name) is { } text
            ? DateTime.ParseExact(text, ["yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss.f"],
                CultureInfo.InvariantCulture, DateTimeStyles.None)
            : null;

    public void Dispose() => _http.Dispose();
}
