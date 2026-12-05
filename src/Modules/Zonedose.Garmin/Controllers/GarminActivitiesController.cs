using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Api;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's Garmin activities, for active users only:
///
/// <list type="bullet">
/// <item>POST /api/garmin/sync: brings new activities from Garmin now. 404 with no
/// key saved, 409 if Garmin refuses the key (expired or revoked), 502 if Garmin
/// cannot be reached.</item>
/// <item>GET  /api/garmin/activities?before=&amp;limit=: the activities synced so far,
/// newest first; <c>before</c> (a start time) pages back.</item>
/// </list>
/// </summary>
[Route("api/garmin")]
public sealed class GarminActivitiesController(UserManager<IUser> userManager, GarminSync sync, GarminActivityStore activities)
    : ApiControllerBase(userManager)
{
    public const int DefaultLimit = 50;
    public const int MaxLimit = 200;

    [HttpPost("sync")]
    public async Task<IActionResult> Sync(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        try
        {
            var result = await sync.SyncAsync(user!.UserId, ct);
            return result is null
                ? Problem(statusCode: StatusCodes.Status404NotFound, detail: "No Garmin key saved")
                : Ok(new GarminSyncOut(result.Fetched, result.Added, result.At));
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

    [HttpGet("activities")]
    public async Task<IActionResult> List([FromQuery] DateTimeOffset? before, [FromQuery] int? limit, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var take = limit ?? DefaultLimit;
        if (take is < 1 or > MaxLimit)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: $"limit must be between 1 and {MaxLimit}");
        }
        var list = await activities.ListAsync(user!.UserId, before, take, ct);
        return Ok(list.Select(a => new GarminActivityOut(
            a.Id, a.Name, a.TypeKey, a.StartTime, a.DurationSeconds, a.DistanceMeters, a.ElevationGainMeters,
            a.AverageHeartRate, a.MaxHeartRate, a.Calories, a.StartLatitude, a.StartLongitude)));
    }
}

public sealed record GarminSyncOut(
    [property: JsonPropertyName("fetched")] int Fetched,
    [property: JsonPropertyName("added")] int Added,
    [property: JsonPropertyName("synced_at")] DateTimeOffset SyncedAt);

public sealed record GarminActivityOut(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("type")] string? Type,
    [property: JsonPropertyName("start_time")] DateTimeOffset StartTime,
    [property: JsonPropertyName("duration_s")] double? DurationSeconds,
    [property: JsonPropertyName("distance_m")] double? DistanceMeters,
    [property: JsonPropertyName("elevation_gain_m")] double? ElevationGainMeters,
    [property: JsonPropertyName("average_hr")] double? AverageHeartRate,
    [property: JsonPropertyName("max_hr")] double? MaxHeartRate,
    [property: JsonPropertyName("calories")] double? Calories,
    [property: JsonPropertyName("start_lat")] double? StartLatitude,
    [property: JsonPropertyName("start_lon")] double? StartLongitude);
