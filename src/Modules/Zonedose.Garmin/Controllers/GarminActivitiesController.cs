using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Tracks;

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
/// <item>GET  /api/garmin/activities/{activityId}/track: the GPS track, point by
/// point; 404 if there is none (yet) or the activity is not the user's.</item>
/// </list>
/// </summary>
[Route("api/garmin")]
public sealed class GarminActivitiesController(
    UserManager<IUser> userManager, GarminSync sync, GarminActivityStore activities, GarminTrackStore tracks)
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
            var result = await sync.SyncAsync(user!.UserId, GarminSync.TracksPerManualSync, ct);
            return result is null
                ? Problem(statusCode: StatusCodes.Status404NotFound, detail: "No Garmin key saved")
                : Ok(new GarminSyncOut(result.Fetched, result.Added, result.TracksAdded, result.DaysSynced, result.At));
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
            a.AverageHeartRate, a.MaxHeartRate, a.Calories, a.StartLatitude, a.StartLongitude, a.HasTrack)));
    }

    [HttpGet("activities/{activityId:long}/track")]
    public async Task<IActionResult> Track(long activityId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var track = await tracks.GetAsync(user!.UserId, activityId, ct);
        if (track is null)
        {
            return Problem(statusCode: StatusCodes.Status404NotFound, detail: "No track for this activity");
        }
        return Ok(new GarminTrackOut(
            track.ActivityId,
            track.StartedAt,
            [.. track.Longitudes.Zip(track.Latitudes, (lon, lat) => new[] { lon, lat })],
            track.Seconds,
            track.AltitudesMeters,
            track.HeartRates));
    }
}

public sealed record GarminSyncOut(
    [property: JsonPropertyName("fetched")] int Fetched,
    [property: JsonPropertyName("added")] int Added,
    [property: JsonPropertyName("tracks_added")] int TracksAdded,
    [property: JsonPropertyName("days_synced")] int DaysSynced,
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
    [property: JsonPropertyName("start_lon")] double? StartLongitude,
    [property: JsonPropertyName("has_track")] bool HasTrack);

/// <summary>
/// A track: <c>coordinates</c> as GeoJSON orders them ([longitude, latitude]),
/// and aligned with them the seconds from <c>started_at</c>, the altitude in
/// metres and the heart rate (null where the watch had none).
/// </summary>
public sealed record GarminTrackOut(
    [property: JsonPropertyName("activity_id")] long ActivityId,
    [property: JsonPropertyName("started_at")] DateTimeOffset StartedAt,
    [property: JsonPropertyName("coordinates")] double[][] Coordinates,
    [property: JsonPropertyName("seconds")] double[] Seconds,
    [property: JsonPropertyName("altitude_m")] double?[] AltitudesMeters,
    [property: JsonPropertyName("heart_rate")] int?[] HeartRates);
