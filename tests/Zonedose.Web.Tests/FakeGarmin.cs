using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Web;

namespace Zonedose.Web.Tests;

/// <summary>A synthetic Garmin activity: made up, never a real person's data.</summary>
public sealed record FakeActivity(long Id, string Name, DateTime StartUtc, string Type = "running", double Distance = 10_000)
{
    /// <summary>The GPS points of its file; none means a file with no position (status "none").</summary>
    public FakePoint[] Track { get; init; } = [];

    /// <summary>Indoor: no start position in the summary, so no track is ever asked for.</summary>
    public bool Indoor { get; init; }

    /// <summary>"fit" (a zipped FIT file), "missing" (404) or "corrupt" (not a zip).</summary>
    public string File { get; init; } = "fit";

    /// <summary>A track of <paramref name="count"/> points, 5 seconds apart, heading north-east from Turin.</summary>
    public FakeActivity WithTrack(int count = 20) => this with
    {
        Track = [.. Enumerable.Range(0, count).Select(i => new FakePoint(
            new DateTimeOffset(StartUtc).AddSeconds(i * 5), 45.07 + i * 0.0001, 7.68 + i * 0.0001, 240 + i, 140 + (i % 10)))],
    };

    private static long _next = 10_000_000_000;

    public static FakeActivity New(DateTime startUtc, string name = "Synthetic run") =>
        new(Interlocked.Increment(ref _next), name, startUtc);

    /// <summary>The shape of SummarizedActivityDTO; local time two hours ahead of UTC.</summary>
    public object ToJson() => new
    {
        activityId = Id,
        activityName = Name,
        startTimeGMT = StartUtc.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
        startTimeLocal = StartUtc.AddHours(2).ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
        activityType = new { typeId = 1, typeKey = Type, parentTypeId = 17 },
        distance = Distance,
        duration = 3000.5,
        elevationGain = 120.0,
        averageHR = 150.0,
        maxHR = 175.0,
        calories = 700.0,
        startLatitude = Indoor ? (double?)null : 45.07,
        startLongitude = Indoor ? (double?)null : 7.68,
        manufacturer = "GARMIN",
    };
}

/// <summary>
/// Stands in for the Garmin Connect Personal API, so no test ever calls Garmin.
/// A test accepts a key, gives it activities, and can revoke it or take Garmin down.
/// </summary>
public sealed class FakeGarmin : HttpMessageHandler
{
    private const string Base = "https://personal.connectapi.garmin.com/";

    private readonly ConcurrentDictionary<string, List<FakeActivity>> _accounts = new();
    private readonly ConcurrentDictionary<string, string> _tokens = new();

    /// <summary>When true, every request fails with 503.</summary>
    public bool Down { get; set; }

    /// <summary>Path and query of every activity list request.</summary>
    public ConcurrentQueue<string> ActivityRequests { get; } = new();

    /// <summary>When true, file downloads fail with 503 (the rest still answers).</summary>
    public bool DownloadsDown { get; set; }

    /// <summary>The activity id of every file download.</summary>
    public ConcurrentQueue<long> Downloads { get; } = new();

    /// <summary>The key of every token request, accepted or not.</summary>
    public ConcurrentQueue<string> TokenRequests { get; } = new();

    /// <summary>Every token issued, to check none reaches the logs.</summary>
    public ConcurrentQueue<string> IssuedTokens { get; } = new();

    /// <summary>Makes the key valid on Garmin (an account with no activities yet).</summary>
    public string Accept(string key)
    {
        _accounts.TryAdd(key, []);
        return key;
    }

    public void Revoke(string key) => _accounts.TryRemove(key, out _);

    public void AddActivities(string key, params FakeActivity[] activities)
    {
        var list = _accounts[key];
        lock (list)
        {
            list.AddRange(activities);
        }
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        await Task.Yield();
        if (Down)
        {
            return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
        }
        var url = request.RequestUri!.GetLeftPart(UriPartial.Path);
        if (url == Base + "personalapitoken-service/personal-api/personal-api-key/token" && request.Method == HttpMethod.Post)
        {
            var auth = request.Headers.Authorization;
            TokenRequests.Enqueue(auth?.Parameter ?? "");
            if (auth?.Scheme != "ApiKey" || auth.Parameter is null || !_accounts.ContainsKey(auth.Parameter))
            {
                return new HttpResponseMessage(HttpStatusCode.Unauthorized);
            }
            var token = "token-" + Guid.NewGuid().ToString("N");
            _tokens[token] = auth.Parameter;
            IssuedTokens.Enqueue(token);
            // Garmin answers with the bare JWT as text
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(token + "\n") };
        }
        if (url == Base + "activitylist-service/activities/search/activities" && request.Method == HttpMethod.Get)
        {
            ActivityRequests.Enqueue(request.RequestUri.PathAndQuery);
            var auth = request.Headers.Authorization;
            if (auth?.Scheme != "Bearer" || auth.Parameter is null || !_tokens.TryGetValue(auth.Parameter, out var key)
                || !_accounts.TryGetValue(key, out var list))
            {
                return new HttpResponseMessage(HttpStatusCode.Unauthorized);
            }
            var query = HttpUtility.ParseQueryString(request.RequestUri.Query);
            var start = int.Parse(query["start"] ?? "0", CultureInfo.InvariantCulture);
            var limit = int.Parse(query["limit"] ?? "99", CultureInfo.InvariantCulture);
            var since = query["startDate"] is { } d ? DateTime.Parse(d, CultureInfo.InvariantCulture) : DateTime.MinValue;
            FakeActivity[] page;
            lock (list)
            {
                page = [.. list.Where(a => a.StartUtc.AddHours(2).Date >= since)
                    .OrderByDescending(a => a.StartUtc).Skip(start).Take(limit)];
            }
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(page.Select(a => a.ToJson())) };
        }
        if (url.StartsWith(Base + "download-service/files/activity/", StringComparison.Ordinal) && request.Method == HttpMethod.Get)
        {
            var id = long.Parse(url[(Base.Length + "download-service/files/activity/".Length)..], CultureInfo.InvariantCulture);
            Downloads.Enqueue(id);
            if (DownloadsDown)
            {
                return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            }
            var auth = request.Headers.Authorization;
            if (auth?.Scheme != "Bearer" || auth.Parameter is null || !_tokens.TryGetValue(auth.Parameter, out var key)
                || !_accounts.TryGetValue(key, out var list))
            {
                return new HttpResponseMessage(HttpStatusCode.Unauthorized);
            }
            FakeActivity? activity;
            lock (list)
            {
                activity = list.FirstOrDefault(a => a.Id == id);
            }
            return activity?.File switch
            {
                null or "missing" => new HttpResponseMessage(HttpStatusCode.NotFound),
                "corrupt" => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent("PK not really a zip"u8.ToArray()) },
                _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(FitWriter.Zip(FitWriter.Activity(activity.Track))) },
            };
        }
        return new HttpResponseMessage(HttpStatusCode.NotFound);
    }
}
