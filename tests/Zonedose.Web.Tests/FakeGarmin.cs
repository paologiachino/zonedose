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

    /// <summary>The laps of its file; the summary counts one when there are none, as Garmin does.</summary>
    public FakeLap[] Laps { get; init; } = [];

    /// <summary>Indoor: no start position in the summary.</summary>
    public bool Indoor { get; init; }

    /// <summary>With a power meter: power, power zones and the power curve in the summary.</summary>
    public bool Power { get; init; } = true;

    /// <summary>"fit" (a zipped FIT file), "missing" (404) or "corrupt" (not a zip).</summary>
    public string File { get; init; } = "fit";

    /// <summary>
    /// A track of <paramref name="count"/> points, 5 seconds apart, heading north-east from Turin,
    /// with distance, speed, cadence and (with <see cref="Power"/>) power at each point.
    /// </summary>
    public FakeActivity WithTrack(int count = 20) => WithTrack(count, 45.07, 7.68);

    /// <summary>The same kind of track from another starting point, <paramref name="step"/> degrees apart.
    /// A <paramref name="latitudeStep"/> of 0 heads due east.</summary>
    public FakeActivity WithTrack(int count, double latitude, double longitude, double step = 0.0001, double? latitudeStep = null) => this with
    {
        Track = [.. Enumerable.Range(0, count).Select(i => new FakePoint(
            new DateTimeOffset(StartUtc).AddSeconds(i * 5), latitude + i * (latitudeStep ?? step), longitude + i * step, 240 + i, 140 + (i % 10),
            Distance: i * 13.6, Speed: 2.72, Power: Power ? 250 + i : null, Cadence: 85.5))],
    };

    /// <summary>Indoors, with <paramref name="count"/> records 5 seconds apart that have measures and no position.</summary>
    public FakeActivity WithMeasures(int count = 20) => WithTrack(count) is var a
        ? a with { Indoor = true, Track = [.. a.Track.Select(p => p with { Latitude = double.NaN, Longitude = double.NaN })] }
        : this;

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
        lapCount = Math.Max(1, Laps.Length),
        manufacturer = "GARMIN",
        movingDuration = 2950.0,
        elapsedDuration = 3100.0,
        elevationLoss = 118.0,
        averageSpeed = 3.33,
        maxSpeed = 4.8,
        averageRunningCadenceInStepsPerMinute = 172.0,
        maxRunningCadenceInStepsPerMinute = 190.0,
        avgStrideLength = 116.2,
        avgGroundContactTime = 245.0,
        aerobicTrainingEffect = 3.4,
        anaerobicTrainingEffect = 1.2,
        trainingEffectLabel = "TEMPO",
        activityTrainingLoad = 145.2,
        vO2MaxValue = 53.0,
        hrTimeInZone_1 = 300.0,
        hrTimeInZone_2 = 900.0,
        hrTimeInZone_3 = 1200.0,
        hrTimeInZone_4 = 500.0,
        hrTimeInZone_5 = 100.5,
        avgPower = Power ? 260.0 : (double?)null,
        maxPower = Power ? 480.0 : (double?)null,
        normPower = Power ? 272.0 : (double?)null,
        powerTimeInZone_1 = Power ? 100.0 : (double?)null,
        powerTimeInZone_2 = Power ? 200.0 : (double?)null,
        powerTimeInZone_3 = Power ? 900.0 : (double?)null,
        powerTimeInZone_4 = Power ? 1300.0 : (double?)null,
        powerTimeInZone_5 = Power ? 400.0 : (double?)null,
        powerTimeInZone_6 = Power ? 80.0 : (double?)null,
        powerTimeInZone_7 = Power ? 20.0 : (double?)null,
        maxAvgPower_5 = Power ? 450.0 : (double?)null,
        maxAvgPower_60 = Power ? 360.0 : (double?)null,
        maxAvgPower_1200 = Power ? 275.0 : (double?)null,
    };
}

/// <summary>A synthetic day of health metrics: made up, never a real person's data.</summary>
public sealed record FakeDay(DateOnly Date, int RestingHr = 52, int Stress = 31, int BodyBatteryHigh = 88, int BodyBatteryLow = 21,
    int Steps = 9876, string HrvStatus = "BALANCED", int HrvLastNight = 55, int HrvWeekly = 58, int SleepScore = 81,
    string SleepQuality = "GOOD", double Vo2Max = 52.4, bool NoReadings = false);

/// <summary>
/// Stands in for the Garmin Connect Personal API, so no test ever calls Garmin.
/// A test accepts a key, gives it activities, and can revoke it or take Garmin down.
/// </summary>
public sealed class FakeGarmin : HttpMessageHandler
{
    private const string Base = "https://personal.connectapi.garmin.com/";

    private readonly ConcurrentDictionary<string, List<FakeActivity>> _accounts = new();
    private readonly ConcurrentDictionary<string, string> _tokens = new();
    private readonly ConcurrentDictionary<string, List<FakeDay>> _days = new();
    private readonly ConcurrentDictionary<string, HashSet<string>> _missing = new();

    /// <summary>Path and query of every daily metrics request.</summary>
    public ConcurrentQueue<string> DailyRequests { get; } = new();

    /// <summary>Gives the account days of health metrics.</summary>
    public void AddDays(string key, params FakeDay[] days)
    {
        var list = _days.GetOrAdd(key, _ => []);
        lock (list)
        {
            list.AddRange(days);
        }
    }

    /// <summary>Makes a source ("summary", "hrv", "sleep", "vo2max") answer 404 for the account, like a watch without it.</summary>
    public void Lacks(string key, string source) => _missing.GetOrAdd(key, _ => []).Add(source);

    /// <summary>Sources ("summary", "hrv", "sleep", "vo2max") answering 429, as a busy Garmin does.</summary>
    public ConcurrentDictionary<string, bool> DailyBusy { get; } = new();

    /// <summary>
    /// How many more API requests (token requests aside) Garmin answers before
    /// saying 429, as its rate limit does; null for no limit.
    /// </summary>
    public int? RequestBudget { get; set; }

    /// <summary>Runs before each answer, with the path asked: for a test that needs something to happen in the middle of a sync.</summary>
    public Func<string, Task>? BeforeAnswer { get; set; }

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

    /// <summary>Replaces the activity with the same id, as an edit on Garmin Connect would.</summary>
    public void Replace(string key, FakeActivity activity)
    {
        var list = _accounts[key];
        lock (list)
        {
            list[list.FindIndex(a => a.Id == activity.Id)] = activity;
        }
    }

    /// <summary>Deletes the activity, as the user would on Garmin Connect.</summary>
    public void Remove(string key, long activityId)
    {
        var list = _accounts[key];
        lock (list)
        {
            list.RemoveAll(a => a.Id == activityId);
        }
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        await Task.Yield();
        if (BeforeAnswer is { } before)
        {
            await before(request.RequestUri!.AbsolutePath);
        }
        if (Down)
        {
            return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
        }
        var url = request.RequestUri!.GetLeftPart(UriPartial.Path);
        if (RequestBudget is { } budget && !url.EndsWith("/personal-api-key/token", StringComparison.Ordinal))
        {
            if (budget <= 0)
            {
                return new HttpResponseMessage(HttpStatusCode.TooManyRequests);
            }
            RequestBudget = budget - 1;
        }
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
        if (Curve(request, url) is { } curve)
        {
            return curve;
        }
        if (Daily(request, url) is { } daily)
        {
            return daily;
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
                _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(FitWriter.Zip(FitWriter.Activity(activity.Track, activity.Laps))) },
            };
        }
        return new HttpResponseMessage(HttpStatusCode.NotFound);
    }

    /// <summary>Path and query of every curve request (HRV readings, Body Battery, heart rate of one day).</summary>
    public ConcurrentQueue<string> CurveRequests { get; } = new();

    /// <summary>
    /// The three endpoints with the readings of one day, shaped as in Garmin's
    /// OpenAPI description: local time is UTC+1, each with its own way of
    /// writing times. A source the account <see cref="Lacks"/> ("hrv",
    /// "body_battery", "heart_rate") or a day never added answers 204.
    /// </summary>
    private HttpResponseMessage? Curve(HttpRequestMessage request, string url)
    {
        var query = HttpUtility.ParseQueryString(request.RequestUri!.Query);
        var path = url[Base.Length..];
        string[] parts = path.Split('/');
        string source;
        DateOnly date;
        if (path == "wellness-service/wellness/bodyBattery/reports/daily" && query["startDate"] == query["endDate"])
        {
            (source, date) = ("body_battery", Day(query["startDate"]));
        }
        else if (path == "wellness-service/wellness/dailyHeartRate")
        {
            (source, date) = ("heart_rate", Day(query["date"]));
        }
        else if (path.StartsWith("hrv-service/hrv/", StringComparison.Ordinal) && parts.Length == 3)
        {
            (source, date) = ("hrv", Day(parts[2]));
        }
        else
        {
            return null;
        }
        CurveRequests.Enqueue(request.RequestUri.PathAndQuery);
        var auth = request.Headers.Authorization;
        if (auth?.Scheme != "Bearer" || auth.Parameter is null || !_tokens.TryGetValue(auth.Parameter, out var key))
        {
            return new HttpResponseMessage(HttpStatusCode.Unauthorized);
        }
        FakeDay? day;
        var list = _days.GetOrAdd(key, _ => []);
        lock (list)
        {
            day = list.LastOrDefault(d => d.Date == date);
        }
        if (day is null || (_missing.TryGetValue(key, out var missing) && missing.Contains(source)))
        {
            return new HttpResponseMessage(HttpStatusCode.NoContent);
        }
        var midnight = new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(1));
        long Ms(double hours) => midnight.AddHours(hours).ToUnixTimeMilliseconds();
        string Gmt(double hours) => midnight.AddHours(hours).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.f", CultureInfo.InvariantCulture);
        string Local(double hours) => midnight.AddHours(hours).DateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.f", CultureInfo.InvariantCulture);
        object body = source switch
        {
            "hrv" => new
            {
                hrvReadings = new[]
                {
                    new { hrvValue = 48, readingTimeGMT = Gmt(-0.5), readingTimeLocal = Local(-0.5) },
                    new { hrvValue = day.HrvLastNight, readingTimeGMT = Gmt(3), readingTimeLocal = Local(3) },
                },
                startTimestampGMT = Gmt(-0.5),
                startTimestampLocal = Local(-0.5),
            },
            "body_battery" => new[]
            {
                new
                {
                    date = Iso(date),
                    charged = 60,
                    drained = 65,
                    startTimestampGMT = Gmt(0),
                    startTimestampLocal = Local(0),
                    // Columns in an order of their own, rows not sorted: the descriptors say which is which
                    bodyBatteryValueDescriptorDTOList = new[]
                    {
                        new { bodyBatteryValueDescriptorIndex = 0, bodyBatteryValueDescriptorKey = "timestamp" },
                        new { bodyBatteryValueDescriptorIndex = 1, bodyBatteryValueDescriptorKey = "bodyBatteryStatus" },
                        new { bodyBatteryValueDescriptorIndex = 2, bodyBatteryValueDescriptorKey = "bodyBatteryLevel" },
                    },
                    bodyBatteryValuesArray = new object[][]
                    {
                        [Ms(7), "MEASURED", day.BodyBatteryHigh],
                        [Ms(0), "MEASURED", 40],
                        [Ms(22.25), "MEASURED", day.BodyBatteryLow],
                    },
                    bodyBatteryActivityEvent = new object[]
                    {
                        new { eventType = "SLEEP", eventStartTimeGmt = Gmt(0.5), timezoneOffset = 3_600_000, durationInMilliseconds = 23_400_000, bodyBatteryImpact = 48 },
                        new { eventType = "ACTIVITY", eventStartTimeGmt = Gmt(17), timezoneOffset = 3_600_000, durationInMilliseconds = 3_600_000, bodyBatteryImpact = -22 },
                    },
                },
            },
            _ => new
            {
                restingHeartRate = day.RestingHr,
                startTimestampGMT = new { date = Gmt(0), localDate = Iso(date) },
                startTimestampLocal = new { date = Local(0), localDate = Iso(date) },
                heartRateValueDescriptors = new[] { new { index = 0, key = "timestamp" }, new { index = 1, key = "heartrate" } },
                heartRateValues = day.NoReadings ? null : new object?[][] { [Ms(0), day.RestingHr + 3], [Ms(0.0333333), null], [Ms(12), 96] },
            },
        };
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(body) };
    }

    /// <summary>
    /// The four daily endpoints, shaped as in Garmin's OpenAPI description, with
    /// its range limits: a longer range gets 400, as a real server could answer.
    /// </summary>
    private HttpResponseMessage? Daily(HttpRequestMessage request, string url)
    {
        string source;
        DateOnly from, to;
        var query = HttpUtility.ParseQueryString(request.RequestUri!.Query);
        var path = url[Base.Length..];
        string[] parts = path.Split('/');
        if (path == "usersummary-service/v2/dailysummaries")
        {
            (source, from, to) = ("summary", Day(query["startDate"]), Day(query["endDate"]));
        }
        else if (path == "sleep-service/sleep/dailySleepSummariesByDate")
        {
            (source, from, to) = ("sleep", Day(query["startDate"]), Day(query["endDate"]));
        }
        else if (path.StartsWith("hrv-service/hrv/daily/", StringComparison.Ordinal))
        {
            (source, from, to) = ("hrv", Day(parts[^2]), Day(parts[^1]));
        }
        else if (path.StartsWith("metrics-service/metrics/maxmet/daily/", StringComparison.Ordinal))
        {
            (source, from, to) = ("vo2max", Day(parts[^2]), Day(parts[^1]));
        }
        else
        {
            return null;
        }
        DailyRequests.Enqueue(request.RequestUri.PathAndQuery);
        var auth = request.Headers.Authorization;
        if (auth?.Scheme != "Bearer" || auth.Parameter is null || !_tokens.TryGetValue(auth.Parameter, out var key))
        {
            return new HttpResponseMessage(HttpStatusCode.Unauthorized);
        }
        if (DailyBusy.ContainsKey(source))
        {
            return new HttpResponseMessage(HttpStatusCode.TooManyRequests);
        }
        var limit = source switch { "summary" => 365, "hrv" => 28, _ => 31 };
        if (to < from || to.DayNumber - from.DayNumber >= limit)
        {
            return new HttpResponseMessage(HttpStatusCode.BadRequest);
        }
        if (_missing.TryGetValue(key, out var missing) && missing.Contains(source))
        {
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }
        FakeDay[] days;
        var list = _days.GetOrAdd(key, _ => []);
        lock (list)
        {
            days = [.. list.Where(d => d.Date >= from && d.Date <= to)];
        }
        object body = source switch
        {
            "summary" => new
            {
                data = days.Select(d => new
                {
                    calendarDate = Iso(d.Date),
                    heartRate = new { restingValue = d.RestingHr, minValue = d.RestingHr - 4, maxValue = 170 },
                    stress = new { avgLevel = d.Stress, maxLevel = 90 },
                    bodyBattery = new { maxValue = d.BodyBatteryHigh, minValue = d.BodyBatteryLow, chargedValue = 60, drainedValue = 65 },
                    movement = new { steps = d.Steps },
                }),
            },
            "hrv" => new
            {
                hrvSummaries = days.Select(d => new
                {
                    calendarDate = Iso(d.Date),
                    weeklyAvg = d.HrvWeekly,
                    lastNightAvg = d.HrvLastNight,
                    lastNight5MinHigh = d.HrvLastNight + 24,
                    status = d.HrvStatus,
                    baseline = new { lowUpper = 45, balancedLow = 50, balancedUpper = 70, markerValue = 0.5 },
                }),
                userProfilePk = 1,
            },
            "sleep" => days.Select(d => new
            {
                calendarDate = Iso(d.Date),
                sleepTimeSeconds = 27000,
                deepSleepSeconds = 5400,
                lightSleepSeconds = 14400,
                remSleepSeconds = 7200,
                awakeSleepSeconds = 900,
                napTimeSeconds = 1200,
                // Local times as Garmin writes them: milliseconds already moved to the local clock
                sleepStartTimestampLocal = new DateTimeOffset(d.Date.AddDays(-1).ToDateTime(new TimeOnly(23, 10)), TimeSpan.Zero).ToUnixTimeMilliseconds(),
                sleepEndTimestampLocal = new DateTimeOffset(d.Date.ToDateTime(new TimeOnly(6, 55)), TimeSpan.Zero).ToUnixTimeMilliseconds(),
                awakeCount = 2,
                averageRespirationValue = 13.4,
                avgHeartRate = 51.0,
                averageSpO2Value = 95.0,
                lowestSpO2Value = 89,
                sleepScores = new
                {
                    overall = new { value = d.SleepScore, qualifierKey = d.SleepQuality },
                    remPercentage = new { value = 27, qualifierKey = "GOOD", optimalStart = 21.0, optimalEnd = 31.0 },
                },
            }),
            _ => days.Select(d => new
            {
                generic = new { calendarDate = Iso(d.Date), vo2MaxPreciseValue = d.Vo2Max, vo2MaxValue = Math.Round(d.Vo2Max) },
                cycling = (object?)null,
            }),
        };
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(body) };
    }

    private static DateOnly Day(string? text) => DateOnly.ParseExact(text!, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
