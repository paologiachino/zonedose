using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Sharing;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's Garmin activities, for active users only:
///
/// <list type="bullet">
/// <item>POST /api/garmin/sync: reads the whole activity list from Garmin now:
/// new activities, those changed on Garmin, and those deleted there. 404 with no
/// key saved, 409 if Garmin refuses the key (expired or revoked), 502 if Garmin
/// cannot be reached.</item>
/// <item>GET  /api/garmin/activities?before=&amp;limit=&amp;q=&amp;sport=&amp;type=&amp;from=&amp;to=:
/// the activities synced so far, newest first; <c>before</c> (a start time) pages
/// back. Optional filters: <c>q</c> a piece of the name, <c>sport</c> one of
/// <see cref="GarminSports.All"/>, <c>type</c> a Garmin type key, <c>from</c> and
/// <c>to</c> local start dates (inclusive).</item>
/// <item>GET  /api/garmin/sports: the user's sports with how many activities each,
/// and the Garmin types in them, for the list's filters.</item>
/// <item>GET  /api/garmin/activities/{activityId}: one activity with the figures of
/// Garmin's summary beyond the list's (zones, power, Training Effect, load,
/// running dynamics); 404 if it is not the user's.</item>
/// <item>GET  /api/garmin/activities/{activityId}/similar?limit=: the user's other
/// activities of the same sport, to compare this one with: same route first, then
/// the closest distance, then the newest; 404 if it is not the user's. It only
/// suggests: any two activities can be compared.</item>
/// <item>GET  /api/garmin/activities/{activityId}/track: the GPS track, point by
/// point; 404 if there is none (yet) or the activity is not the user's.</item>
/// <item>GET  /api/garmin/activities/{activityId}/laps: the laps the watch
/// recorded, on the same clock as the track or the measures; 404 if the activity
/// is not the user's.</item>
/// <item>PATCH /api/garmin/activities/{activityId}: {"visibility": "public"|"private"}
/// sets who may see this activity; 404 if it is not the user's, 422 for another
/// value. Allowed without consent: the choice is kept and counts once the user
/// consents to share (decision 0004).</item>
/// </list>
/// </summary>
[Route("api/garmin")]
public sealed class GarminActivitiesController(
    UserManager<IUser> userManager, GarminSync sync, GarminActivityStore activities, GarminTrackStore tracks, TimeProvider clock)
    : ApiControllerBase(userManager)
{
    public const int DefaultLimit = 50;
    public const int MaxLimit = 200;
    public const int MaxSearchLength = 100;
    public const int DefaultSimilarLimit = 20;
    public const int MaxSimilarLimit = 50;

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
            var result = await sync.SyncAsync(user!.UserId, GarminSync.TracksPerManualSync, full: true, ct);
            return result is null
                ? Problem(statusCode: StatusCodes.Status404NotFound, detail: "No Garmin key saved")
                : Ok(new GarminSyncOut(result.Fetched, result.Added, result.Updated, result.Removed, result.TracksAdded, result.DaysSynced, result.At));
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
    public async Task<IActionResult> List(
        [FromQuery] DateTimeOffset? before, [FromQuery] int? limit, [FromQuery] string? q, [FromQuery] string? sport,
        [FromQuery] string? type, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, CancellationToken ct)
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
        if (sport is not null && !GarminSports.All.Contains(sport))
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: $"sport must be one of {string.Join(", ", GarminSports.All)}");
        }
        if (from > to)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: "from must not be after to");
        }
        var search = string.IsNullOrWhiteSpace(q) ? null : q.Trim();
        if (search?.Length > MaxSearchLength)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: $"q must be at most {MaxSearchLength} characters");
        }
        string[]? types = null;
        if (sport is not null)
        {
            // The user's own types in that sport: the category is computed, not stored
            types = [.. (await activities.TypeCountsAsync(user!.UserId, ct))
                .Where(t => GarminSports.Of(t.TypeKey) == sport)
                .Select(t => t.TypeKey ?? "")];
        }
        if (!string.IsNullOrEmpty(type))
        {
            types = types is null || types.Contains(type) ? [type] : [];
        }
        var list = await activities.ListAsync(user!.UserId, before, take, ct, new ActivityFilter(types, search, from, to));
        return Ok(list.Select(ToOut));
    }

    [HttpGet("sports")]
    public async Task<IActionResult> Sports(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var counts = await activities.TypeCountsAsync(user!.UserId, ct);
        return Ok(counts
            .GroupBy(t => GarminSports.Of(t.TypeKey))
            .OrderBy(g => Array.IndexOf(GarminSports.All, g.Key))
            .Select(g => new GarminSportOut(g.Key, g.Sum(t => t.Count),
                [.. g.Where(t => t.TypeKey is not null).Select(t => new GarminTypeCountOut(t.TypeKey!, t.Count))])));
    }

    private static GarminActivityOut ToOut(StoredActivity a) => new(
        a.Id, a.Name, a.TypeKey, GarminSports.Of(a.TypeKey), a.StartTime, a.DurationSeconds, a.DistanceMeters, a.ElevationGainMeters,
        a.AverageHeartRate, a.MaxHeartRate, a.Calories, a.StartLatitude, a.StartLongitude, a.HasTrack, a.Visibility);

    [HttpGet("activities/{activityId:long}")]
    public async Task<IActionResult> Get(long activityId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await activities.GetAsync(user!.UserId, activityId, ct) is not var (a, summary))
        {
            return Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such activity");
        }
        var d = GarminActivityDetails.From(summary);
        return Ok(new GarminActivityDetailOut(
            ToOut(a),
            new GarminDurationsOut(d.MovingDurationSeconds, d.ElapsedDurationSeconds),
            new GarminElevationOut(d.ElevationLossMeters, d.MinElevationMeters, d.MaxElevationMeters),
            new GarminSpeedOut(d.AverageSpeed, d.MaxSpeed, d.AverageGradeAdjustedSpeed),
            new GarminCadenceOut(d.AverageRunCadence, d.MaxRunCadence, d.AverageBikeCadence, d.MaxBikeCadence),
            new GarminRunningDynamicsOut(d.AverageStrideLengthCm, d.AverageGroundContactMs, d.AverageVerticalOscillationCm, d.AverageVerticalRatio),
            new GarminPowerOut(d.AveragePower, d.MaxPower, d.NormalizedPower, d.TrainingStressScore, d.IntensityFactor,
                d.PowerCurve?.Select(p => new GarminPowerPointOut(p.Key, p.Value)).ToArray()),
            new GarminTrainingOut(d.AerobicTrainingEffect, d.AnaerobicTrainingEffect, d.TrainingEffectLabel, d.TrainingLoad, d.Vo2Max),
            d.HeartRateZonesSeconds,
            d.PowerZonesSeconds,
            d.AverageRespirationRate,
            d.BodyBatteryChange));
    }

    [HttpPatch("activities/{activityId:long}")]
    public async Task<IActionResult> SetVisibility(long activityId, [FromBody] GarminVisibilityIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body?.Visibility is not { } visibility || !GarminVisibility.All.Contains(visibility))
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: $"visibility must be one of {string.Join(", ", GarminVisibility.All)}");
        }
        if (!await activities.SetVisibilityAsync(user!.UserId, activityId, visibility, clock.GetUtcNow(), ct)
            || await activities.GetAsync(user.UserId, activityId, ct) is not var (a, _))
        {
            return Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such activity");
        }
        return Ok(ToOut(a));
    }

    [HttpGet("activities/{activityId:long}/similar")]
    public async Task<IActionResult> Similar(long activityId, [FromQuery] int? limit, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var take = limit ?? DefaultSimilarLimit;
        if (take is < 1 or > MaxSimilarLimit)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: $"limit must be between 1 and {MaxSimilarLimit}");
        }
        if (await activities.GetAsync(user!.UserId, activityId, ct) is not var (reference, _))
        {
            return Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such activity");
        }
        var sport = GarminSports.Of(reference.TypeKey);
        string[] types = [.. (await activities.TypeCountsAsync(user.UserId, ct))
            .Where(t => GarminSports.Of(t.TypeKey) == sport)
            .Select(t => t.TypeKey ?? "")];
        var similar = await activities.SimilarAsync(user.UserId, activityId, types, take, ct);
        return Ok(similar.Select(s => new GarminSimilarOut(ToOut(s.Activity), s.SameRoute)));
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
            track.HeartRates,
            track.DistancesMeters,
            track.SpeedsMetersPerSecond,
            track.PowersWatts,
            track.CadencesRpm));
    }

    [HttpGet("activities/{activityId:long}/measures")]
    public async Task<IActionResult> Measures(long activityId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var measures = await tracks.MeasuresAsync(user!.UserId, activityId, ct);
        return measures is null
            ? Problem(statusCode: StatusCodes.Status404NotFound, detail: "No measures for this activity: it has a track, or its file is still to be read")
            : Ok(new GarminMeasuresOut(
                measures.ActivityId,
                measures.Seconds,
                measures.HeartRates,
                measures.DistancesMeters,
                measures.SpeedsMetersPerSecond,
                measures.PowersWatts,
                measures.CadencesRpm));
    }

    [HttpGet("activities/{activityId:long}/laps")]
    public async Task<IActionResult> Laps(long activityId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var laps = await tracks.LapsAsync(user!.UserId, activityId, ct);
        return laps is null
            ? Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such activity")
            : Ok(ToOut(activityId, laps));
    }

    /// <summary>The warm-up is one or more laps from the start, never one in the middle: a number says it all.</summary>
    [HttpPut("activities/{activityId:long}/laps/warmup")]
    public async Task<IActionResult> SetWarmup(long activityId, [FromBody] GarminWarmupIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await tracks.LapsAsync(user!.UserId, activityId, ct) is not { } laps)
        {
            return Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such activity");
        }
        if (body?.Laps is not { } warmup || warmup < 0 || (warmup > 0 && warmup >= laps.Laps.Count))
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: "laps must be 0 or more, and leave at least one lap of the activity out");
        }
        return await tracks.SetWarmupAsync(user.UserId, activityId, warmup, ct)
            ? Ok(ToOut(activityId, laps with { ChosenWarmup = warmup }))
            : Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such activity");
    }

    private static GarminLapsOut ToOut(long activityId, StoredLaps laps) =>
        new(activityId, laps.Pending, laps.Warmup, [.. laps.Laps.Select(l => new GarminLapOut(
            l.Number, l.StartSeconds, l.ElapsedSeconds, l.TimerSeconds, l.DistanceMeters, l.AverageHeartRate, l.MaxHeartRate,
            l.AveragePowerWatts, l.MaxPowerWatts, l.AverageCadenceRpm, l.AscentMeters, l.DescentMeters, l.Intensity))]);
}

/// <summary>The laps of an activity; <c>pending</c> when Garmin counts some and its file is still to be read for them.</summary>
public sealed record GarminLapsOut(
    [property: JsonPropertyName("activity_id")] long ActivityId,
    [property: JsonPropertyName("pending")] bool Pending,
    [property: JsonPropertyName("warmup_laps")] int WarmupLaps,
    [property: JsonPropertyName("laps")] GarminLapOut[] Laps);

/// <summary>The body of PUT /api/garmin/activities/{activityId}/laps/warmup: how many laps from the start.</summary>
public sealed record GarminWarmupIn(
    [property: JsonPropertyName("laps")] int? Laps);

/// <summary>One lap: <c>start_s</c> is on the clock of the track's (or the measures') <c>seconds</c>.</summary>
public sealed record GarminLapOut(
    [property: JsonPropertyName("number")] int Number,
    [property: JsonPropertyName("start_s")] double StartSeconds,
    [property: JsonPropertyName("elapsed_s")] double ElapsedSeconds,
    [property: JsonPropertyName("timer_s")] double? TimerSeconds,
    [property: JsonPropertyName("distance_m")] double? DistanceMeters,
    [property: JsonPropertyName("average_hr")] int? AverageHeartRate,
    [property: JsonPropertyName("max_hr")] int? MaxHeartRate,
    [property: JsonPropertyName("average_power_w")] int? AveragePowerWatts,
    [property: JsonPropertyName("max_power_w")] int? MaxPowerWatts,
    [property: JsonPropertyName("average_cadence_rpm")] double? AverageCadenceRpm,
    [property: JsonPropertyName("elevation_gain_m")] int? ElevationGainMeters,
    [property: JsonPropertyName("elevation_loss_m")] int? ElevationLossMeters,
    [property: JsonPropertyName("intensity")] string? Intensity);

public sealed record GarminSyncOut(
    [property: JsonPropertyName("fetched")] int Fetched,
    [property: JsonPropertyName("added")] int Added,
    [property: JsonPropertyName("updated")] int Updated,
    [property: JsonPropertyName("removed")] int Removed,
    [property: JsonPropertyName("tracks_added")] int TracksAdded,
    [property: JsonPropertyName("days_synced")] int DaysSynced,
    [property: JsonPropertyName("synced_at")] DateTimeOffset SyncedAt);

public sealed record GarminActivityOut(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("type")] string? Type,
    [property: JsonPropertyName("sport")] string Sport,
    [property: JsonPropertyName("start_time")] DateTimeOffset StartTime,
    [property: JsonPropertyName("duration_s")] double? DurationSeconds,
    [property: JsonPropertyName("distance_m")] double? DistanceMeters,
    [property: JsonPropertyName("elevation_gain_m")] double? ElevationGainMeters,
    [property: JsonPropertyName("average_hr")] double? AverageHeartRate,
    [property: JsonPropertyName("max_hr")] double? MaxHeartRate,
    [property: JsonPropertyName("calories")] double? Calories,
    [property: JsonPropertyName("start_lat")] double? StartLatitude,
    [property: JsonPropertyName("start_lon")] double? StartLongitude,
    [property: JsonPropertyName("has_track")] bool HasTrack,
    [property: JsonPropertyName("visibility")] string Visibility);

/// <summary>What an activity without a track measured over time: arrays aligned, all empty when its file has nothing.</summary>
public sealed record GarminMeasuresOut(
    [property: JsonPropertyName("activity_id")] long ActivityId,
    [property: JsonPropertyName("seconds")] double[] Seconds,
    [property: JsonPropertyName("heart_rate")] int?[] HeartRates,
    [property: JsonPropertyName("distance_m")] double?[] DistancesMeters,
    [property: JsonPropertyName("speed_mps")] double?[] SpeedsMetersPerSecond,
    [property: JsonPropertyName("power_w")] int?[] PowersWatts,
    [property: JsonPropertyName("cadence_rpm")] double?[] CadencesRpm);

/// <summary>The body of PATCH /api/garmin/activities/{activityId}.</summary>
public sealed record GarminVisibilityIn(
    [property: JsonPropertyName("visibility")] string? Visibility);

/// <summary>An activity suggested for a comparison: the list's fields, and whether it followed the same route.</summary>
public sealed record GarminSimilarOut(
    [property: JsonIgnore] GarminActivityOut Activity,
    [property: JsonPropertyName("same_route")] bool SameRoute)
{
    [JsonPropertyName("id")] public long Id => Activity.Id;
    [JsonPropertyName("name")] public string? Name => Activity.Name;
    [JsonPropertyName("type")] public string? Type => Activity.Type;
    [JsonPropertyName("sport")] public string Sport => Activity.Sport;
    [JsonPropertyName("start_time")] public DateTimeOffset StartTime => Activity.StartTime;
    [JsonPropertyName("duration_s")] public double? DurationSeconds => Activity.DurationSeconds;
    [JsonPropertyName("distance_m")] public double? DistanceMeters => Activity.DistanceMeters;
    [JsonPropertyName("elevation_gain_m")] public double? ElevationGainMeters => Activity.ElevationGainMeters;
    [JsonPropertyName("average_hr")] public double? AverageHeartRate => Activity.AverageHeartRate;
    [JsonPropertyName("max_hr")] public double? MaxHeartRate => Activity.MaxHeartRate;
    [JsonPropertyName("calories")] public double? Calories => Activity.Calories;
    [JsonPropertyName("start_lat")] public double? StartLatitude => Activity.StartLatitude;
    [JsonPropertyName("start_lon")] public double? StartLongitude => Activity.StartLongitude;
    [JsonPropertyName("has_track")] public bool HasTrack => Activity.HasTrack;
    [JsonPropertyName("visibility")] public string Visibility => Activity.Visibility;
}

/// <summary>A sport category with its activity count and the Garmin types in it, most used first.</summary>
public sealed record GarminSportOut(
    [property: JsonPropertyName("sport")] string Sport,
    [property: JsonPropertyName("count")] int Count,
    [property: JsonPropertyName("types")] GarminTypeCountOut[] Types);

public sealed record GarminTypeCountOut(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("count")] int Count);

/// <summary>
/// One activity: the list's fields under <c>activity</c>, then Garmin's other
/// figures grouped by topic, null where the watch or the sport has none.
/// Zones are seconds in zone 1, 2, ... as Garmin counted them with the user's
/// zones at the time.
/// </summary>
public sealed record GarminActivityDetailOut(
    [property: JsonPropertyName("activity")] GarminActivityOut Activity,
    [property: JsonPropertyName("durations")] GarminDurationsOut Durations,
    [property: JsonPropertyName("elevation")] GarminElevationOut Elevation,
    [property: JsonPropertyName("speed")] GarminSpeedOut Speed,
    [property: JsonPropertyName("cadence")] GarminCadenceOut Cadence,
    [property: JsonPropertyName("running_dynamics")] GarminRunningDynamicsOut RunningDynamics,
    [property: JsonPropertyName("power")] GarminPowerOut Power,
    [property: JsonPropertyName("training")] GarminTrainingOut Training,
    [property: JsonPropertyName("hr_zones_s")] double?[]? HeartRateZonesSeconds,
    [property: JsonPropertyName("power_zones_s")] double?[]? PowerZonesSeconds,
    [property: JsonPropertyName("respiration_avg")] double? AverageRespirationRate,
    [property: JsonPropertyName("body_battery_change")] double? BodyBatteryChange);

public sealed record GarminDurationsOut(
    [property: JsonPropertyName("moving_s")] double? MovingSeconds,
    [property: JsonPropertyName("elapsed_s")] double? ElapsedSeconds);

public sealed record GarminElevationOut(
    [property: JsonPropertyName("loss_m")] double? LossMeters,
    [property: JsonPropertyName("min_m")] double? MinMeters,
    [property: JsonPropertyName("max_m")] double? MaxMeters);

public sealed record GarminSpeedOut(
    [property: JsonPropertyName("average_mps")] double? Average,
    [property: JsonPropertyName("max_mps")] double? Max,
    [property: JsonPropertyName("grade_adjusted_mps")] double? GradeAdjusted);

public sealed record GarminCadenceOut(
    [property: JsonPropertyName("run_average_spm")] double? RunAverage,
    [property: JsonPropertyName("run_max_spm")] double? RunMax,
    [property: JsonPropertyName("bike_average_rpm")] double? BikeAverage,
    [property: JsonPropertyName("bike_max_rpm")] double? BikeMax);

public sealed record GarminRunningDynamicsOut(
    [property: JsonPropertyName("stride_length_cm")] double? StrideLengthCm,
    [property: JsonPropertyName("ground_contact_ms")] double? GroundContactMs,
    [property: JsonPropertyName("vertical_oscillation_cm")] double? VerticalOscillationCm,
    [property: JsonPropertyName("vertical_ratio")] double? VerticalRatio);

/// <summary>Power in watts; <c>curve</c> is the best average power over each duration.</summary>
public sealed record GarminPowerOut(
    [property: JsonPropertyName("average_w")] double? Average,
    [property: JsonPropertyName("max_w")] double? Max,
    [property: JsonPropertyName("normalized_w")] double? Normalized,
    [property: JsonPropertyName("training_stress_score")] double? TrainingStressScore,
    [property: JsonPropertyName("intensity_factor")] double? IntensityFactor,
    [property: JsonPropertyName("curve")] GarminPowerPointOut[]? Curve);

public sealed record GarminPowerPointOut(
    [property: JsonPropertyName("seconds")] int Seconds,
    [property: JsonPropertyName("watts")] double Watts);

public sealed record GarminTrainingOut(
    [property: JsonPropertyName("aerobic_effect")] double? AerobicEffect,
    [property: JsonPropertyName("anaerobic_effect")] double? AnaerobicEffect,
    [property: JsonPropertyName("effect_label")] string? EffectLabel,
    [property: JsonPropertyName("load")] double? Load,
    [property: JsonPropertyName("vo2max")] double? Vo2Max);

/// <summary>
/// A track: <c>coordinates</c> as GeoJSON orders them ([longitude, latitude]),
/// and aligned with them the seconds from <c>started_at</c>, the altitude in
/// metres, the heart rate, the distance from the start in metres, the speed in
/// metres per second, the power in watts and the cadence as the FIT file has
/// it (rpm; for running, strides of one foot: steps per minute are twice
/// that). Null where the watch had none.
/// </summary>
public sealed record GarminTrackOut(
    [property: JsonPropertyName("activity_id")] long ActivityId,
    [property: JsonPropertyName("started_at")] DateTimeOffset StartedAt,
    [property: JsonPropertyName("coordinates")] double[][] Coordinates,
    [property: JsonPropertyName("seconds")] double[] Seconds,
    [property: JsonPropertyName("altitude_m")] double?[] AltitudesMeters,
    [property: JsonPropertyName("heart_rate")] int?[] HeartRates,
    [property: JsonPropertyName("distance_m")] double?[] DistancesMeters,
    [property: JsonPropertyName("speed_mps")] double?[] SpeedsMetersPerSecond,
    [property: JsonPropertyName("power_w")] int?[] PowersWatts,
    [property: JsonPropertyName("cadence_rpm")] double?[] CadencesRpm);
