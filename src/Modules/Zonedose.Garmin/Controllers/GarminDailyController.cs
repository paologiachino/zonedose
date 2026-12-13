using System.Globalization;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Daily;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's daily health metrics, for active users only:
///
/// <list type="bullet">
/// <item>GET /api/garmin/daily?from=yyyy-MM-dd&amp;to=yyyy-MM-dd: oldest first, only the
/// days with data. Without dates, the last 30 days; at most 366 days at a time.</item>
/// <item>GET /api/garmin/daily/{date}: one day, with the figures its pages show beyond
/// the list's; null where there is nothing. Never calls Garmin.</item>
/// <item>GET /api/garmin/daily/{date}/curves/{curve}: the readings within the day, "hrv",
/// "body-battery" or "heart-rate"; asked to Garmin the first time, then kept.</item>
/// </list>
/// </summary>
[Route("api/garmin/daily")]
public sealed class GarminDailyController(UserManager<IUser> userManager, GarminDailyStore daily, GarminCurves curves, TimeProvider time)
    : ApiControllerBase(userManager)
{
    public const int DefaultDays = 30;
    public const int MaxDays = 366;

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var last = to ?? DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime);
        var first = from ?? last.AddDays(-(DefaultDays - 1));
        if (first > last || last.DayNumber - first.DayNumber >= MaxDays)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: $"from must not be after to, and the range at most {MaxDays} days");
        }
        var days = await daily.ListAsync(user!.UserId, first, last, ct);
        return Ok(days.Select(ToOut));
    }

    [HttpGet("{date}")]
    public async Task<IActionResult> Day(string date, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return Parse(date) is { } day ? Ok(new GarminDayDetailOut(await daily.DayAsync(user!.UserId, day, ct))) : NotADate();
    }

    [HttpGet("{date}/curves/{curve}")]
    public async Task<IActionResult> Curve(string date, string curve, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (Parse(date) is not { } day)
        {
            return NotADate();
        }
        if (GarminCurve.All.FirstOrDefault(c => c.Name == curve) is not { } wanted)
        {
            return Problem(statusCode: StatusCodes.Status404NotFound,
                detail: $"curve must be one of {string.Join(", ", GarminCurve.All.Select(c => c.Name))}");
        }
        // Tomorrow may already have begun where the user is
        if (day > DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime).AddDays(1))
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: "date must not be in the future");
        }
        try
        {
            return await curves.GetAsync(user!.UserId, day, wanted, ct) is { } points
                ? Ok(new GarminCurveOut(day, wanted.Name,
                    [.. points.Points.Select(p => Clock(p.Time))],
                    [.. points.Points.Select(p => p.Value)],
                    [.. points.Events.Select(e => new GarminCurveEventOut(e.Type, Clock(e.Start), e.DurationSeconds, e.Impact))]))
                : Problem(statusCode: StatusCodes.Status404NotFound, detail: "No Garmin key saved");
        }
        catch (GarminKeyRejectedException exception)
        {
            return Problem(statusCode: StatusCodes.Status409Conflict, detail: exception.Message);
        }
        catch (GarminUnavailableException exception)
        {
            return Problem(statusCode: StatusCodes.Status502BadGateway, detail: exception.Message);
        }
    }

    private static DateOnly? Parse(string date) =>
        DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ? day : null;

    private ObjectResult NotADate() => Problem(statusCode: StatusCodes.Status404NotFound, detail: "date must be yyyy-MM-dd");

    /// <summary>The watch's local clock, without an offset: the pages show it as it is, whatever the browser's time zone.</summary>
    internal static string Clock(DateTime time) => time.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);

    internal static GarminDayOut ToOut(GarminDay d) => new(
            d.Date, d.RestingHeartRate, d.StressAverage, d.BodyBatteryHigh, d.BodyBatteryLow, d.BodyBatteryCharged,
            d.BodyBatteryDrained, d.Steps, d.HrvStatus, d.HrvLastNight, d.HrvWeeklyAverage, d.HrvBalancedLow,
            d.HrvBalancedHigh, d.SleepScore, d.SleepQuality, d.SleepSeconds, d.DeepSleepSeconds, d.LightSleepSeconds,
            d.RemSleepSeconds, d.AwakeSeconds, d.Vo2Max);
}

public record GarminDayOut(
    [property: JsonPropertyName("date")] DateOnly Date,
    [property: JsonPropertyName("resting_hr")] int? RestingHeartRate,
    [property: JsonPropertyName("stress_avg")] int? StressAverage,
    [property: JsonPropertyName("body_battery_high")] int? BodyBatteryHigh,
    [property: JsonPropertyName("body_battery_low")] int? BodyBatteryLow,
    [property: JsonPropertyName("body_battery_charged")] int? BodyBatteryCharged,
    [property: JsonPropertyName("body_battery_drained")] int? BodyBatteryDrained,
    [property: JsonPropertyName("steps")] int? Steps,
    [property: JsonPropertyName("hrv_status")] string? HrvStatus,
    [property: JsonPropertyName("hrv_last_night")] int? HrvLastNight,
    [property: JsonPropertyName("hrv_weekly_avg")] int? HrvWeeklyAverage,
    [property: JsonPropertyName("hrv_balanced_low")] int? HrvBalancedLow,
    [property: JsonPropertyName("hrv_balanced_high")] int? HrvBalancedHigh,
    [property: JsonPropertyName("sleep_score")] int? SleepScore,
    [property: JsonPropertyName("sleep_quality")] string? SleepQuality,
    [property: JsonPropertyName("sleep_s")] int? SleepSeconds,
    [property: JsonPropertyName("deep_sleep_s")] int? DeepSleepSeconds,
    [property: JsonPropertyName("light_sleep_s")] int? LightSleepSeconds,
    [property: JsonPropertyName("rem_sleep_s")] int? RemSleepSeconds,
    [property: JsonPropertyName("awake_s")] int? AwakeSeconds,
    [property: JsonPropertyName("vo2max")] double? Vo2Max);

/// <summary>A day of the list plus the figures only its own pages show.</summary>
public sealed record GarminDayDetailOut : GarminDayOut
{
    public GarminDayDetailOut(GarminDayDetail detail) : base(GarminDailyController.ToOut(detail.Day)) => Detail = detail;

    [JsonIgnore] public GarminDayDetail Detail { get; }

    [JsonPropertyName("hr_min")] public int? HeartRateMin => Detail.HeartRateMin;
    [JsonPropertyName("hr_max")] public int? HeartRateMax => Detail.HeartRateMax;
    [JsonPropertyName("hrv_5min_high")] public int? HrvFiveMinuteHigh => Detail.HrvFiveMinuteHigh;
    [JsonPropertyName("sleep_start")] public string? SleepStart => Detail.SleepStart is { } t ? GarminDailyController.Clock(t) : null;
    [JsonPropertyName("sleep_end")] public string? SleepEnd => Detail.SleepEnd is { } t ? GarminDailyController.Clock(t) : null;
    [JsonPropertyName("awake_count")] public int? AwakeCount => Detail.AwakeCount;
    [JsonPropertyName("nap_s")] public int? NapSeconds => Detail.NapSeconds;
    [JsonPropertyName("sleep_respiration")] public double? SleepRespiration => Detail.SleepRespiration;
    [JsonPropertyName("sleep_hr")] public int? SleepHeartRate => Detail.SleepHeartRate;
    [JsonPropertyName("sleep_spo2_avg")] public int? SleepSpO2Average => Detail.SleepSpO2Average;
    [JsonPropertyName("sleep_spo2_min")] public int? SleepSpO2Min => Detail.SleepSpO2Min;
    [JsonPropertyName("sleep_scores")]
    public IEnumerable<GarminSleepScoreOut> SleepScores =>
        Detail.SleepScores.Select(s => new GarminSleepScoreOut(s.Key, s.Value, s.Quality, s.OptimalLow, s.OptimalHigh));
}

public sealed record GarminSleepScoreOut(
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("value")] int? Value,
    [property: JsonPropertyName("quality")] string? Quality,
    [property: JsonPropertyName("optimal_low")] double? OptimalLow,
    [property: JsonPropertyName("optimal_high")] double? OptimalHigh);

/// <summary>Readings within a day: times and values aligned, null for a gap.</summary>
public sealed record GarminCurveOut(
    [property: JsonPropertyName("date")] DateOnly Date,
    [property: JsonPropertyName("curve")] string Curve,
    [property: JsonPropertyName("times")] IReadOnlyList<string> Times,
    [property: JsonPropertyName("values")] IReadOnlyList<int?> Values,
    [property: JsonPropertyName("events")] IReadOnlyList<GarminCurveEventOut> Events);

public sealed record GarminCurveEventOut(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("start")] string Start,
    [property: JsonPropertyName("duration_s")] int DurationSeconds,
    [property: JsonPropertyName("impact")] int? Impact);
