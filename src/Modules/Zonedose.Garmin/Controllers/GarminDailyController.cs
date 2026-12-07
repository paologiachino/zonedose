using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Daily;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's daily health metrics, for active users only:
/// GET /api/garmin/daily?from=yyyy-MM-dd&amp;to=yyyy-MM-dd, oldest first, only the
/// days with data. Without dates, the last 30 days; at most 366 days at a time.
/// </summary>
[Route("api/garmin/daily")]
public sealed class GarminDailyController(UserManager<IUser> userManager, GarminDailyStore daily, TimeProvider time)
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
        return Ok(days.Select(d => new GarminDayOut(
            d.Date, d.RestingHeartRate, d.StressAverage, d.BodyBatteryHigh, d.BodyBatteryLow, d.BodyBatteryCharged,
            d.BodyBatteryDrained, d.Steps, d.HrvStatus, d.HrvLastNight, d.HrvWeeklyAverage, d.HrvBalancedLow,
            d.HrvBalancedHigh, d.SleepScore, d.SleepQuality, d.SleepSeconds, d.DeepSleepSeconds, d.LightSleepSeconds,
            d.RemSleepSeconds, d.AwakeSeconds, d.Vo2Max)));
    }
}

public sealed record GarminDayOut(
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
