using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's segments, for active users only. Nobody sees anyone
/// else's segments or passes.
///
/// <list type="bullet">
/// <item>GET    /api/garmin/segments?status=&amp;sport=: the confirmed segments,
/// newest first, or with <c>status=proposed</c> the stretches proposed as
/// segments, at most <see cref="MaxProposals"/>, the most covered first; each with
/// how many passes it has, the best time and a simplified line for the map. <c>sport</c> is one of
/// <see cref="SegmentSports.All"/>.</item>
/// <item>POST   /api/garmin/segments: {"activity_id", "from", "to", "name"}: a
/// segment from the stretch between two points of an activity's track, with the
/// passes of the past activities. 404 if the activity or its track is not there,
/// 422 for a sport without segments, a bad or too short stretch, or a bad name.</item>
/// <item>GET    /api/garmin/segments/{segmentId}: one segment with its line and the
/// ranking of its passes.</item>
/// <item>PATCH  /api/garmin/segments/{segmentId}: {"name", "status"}, at
/// least one: renames it, and with <c>confirmed</c> makes a proposal a segment (it
/// needs a name); with <c>dismissed</c> refuses a proposal for good (204).</item>
/// <item>PUT    /api/garmin/segments/{segmentId}/line: {"activity_id", "from", "to"}:
/// moves the ends of a confirmed segment: its line becomes that stretch of an
/// activity of the same sport, and its passes are found again. Refused as the POST.</item>
/// <item>DELETE /api/garmin/segments/{segmentId}: deletes it and its passes; the
/// same stretch is not proposed again if it once was.</item>
/// <item>GET    /api/garmin/activities/{activityId}/segments: the passes of one
/// activity in the order they were covered, each with its place on its segment;
/// 404 if the activity is not the user's.</item>
/// </list>
/// </summary>
[Route("api/garmin")]
public sealed class GarminSegmentsController(
    UserManager<IUser> userManager, GarminSegmentStore segments, SegmentExaminer examiner, SegmentProposer proposer,
    GarminActivityStore activities, GarminTrackStore tracks, TimeProvider clock)
    : ApiControllerBase(userManager)
{
    public const int MaxNameLength = 100;

    /// <summary>Proposals shown at a time: the others take the place of those answered.</summary>
    public const int MaxProposals = 5;

    [HttpGet("segments")]
    public async Task<IActionResult> List([FromQuery] string? sport, [FromQuery] string? status, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (sport is not null && !SegmentSports.All.Contains(sport))
        {
            return Invalid($"sport must be one of {string.Join(", ", SegmentSports.All)}");
        }
        return status switch
        {
            null or GarminSegmentStore.Confirmed => Ok(await WithLinesAsync(user!.UserId, await segments.ListAsync(user.UserId, sport, ct), ct)),
            GarminSegmentStore.Proposed => Ok(await WithLinesAsync(user!.UserId, await segments.ProposalsAsync(user.UserId, sport, MaxProposals, ct), ct)),
            _ => Invalid("status must be confirmed or proposed"),
        };
    }

    [HttpPost("segments")]
    public async Task<IActionResult> Create([FromBody] GarminSegmentIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body is not { ActivityId: { } activityId, From: { } from, To: { } to })
        {
            return InvalidStretch();
        }
        if (ValidName(body.Name) is not { } name)
        {
            return InvalidName();
        }
        var (stretch, refused) = await CutAsync(user!.UserId, activityId, from, to, ct);
        if (stretch is not var (sport, line))
        {
            return refused!;
        }
        var climb = SegmentGeometry.Climb(line.AltitudesMeters);
        var segment = new NewSegment(sport, "custom", name, GarminSegmentStore.Confirmed, line, climb?.Gain, climb?.Loss, SegmentGeometry.AverageGrade(line));
        var id = await segments.AddAsync(user.UserId, segment, clock.GetUtcNow(), ct);
        await examiner.ExamineSegmentAsync(user.UserId, new SegmentShape(id, sport, line), SegmentExaminer.MaxActivitiesAtCreation, ct);
        await proposer.WithdrawAsync(user.UserId, sport, line, ct);
        return await DetailAsync(user.UserId, id, ct) is { } detail
            ? Created($"/api/garmin/segments/{id}", detail)
            : Missing("No such segment");
    }

    [HttpGet("segments/{segmentId:long}")]
    public async Task<IActionResult> Get(long segmentId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await DetailAsync(user!.UserId, segmentId, ct) is { } detail ? Ok(detail) : Missing("No such segment");
    }

    [HttpPatch("segments/{segmentId:long}")]
    public async Task<IActionResult> Update(long segmentId, [FromBody] GarminSegmentChangeIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body is null or { Name: null, Status: null })
        {
            return Invalid("name or status is required");
        }
        if (body.Status is not (null or GarminSegmentStore.Confirmed or GarminSegmentStore.Dismissed))
        {
            return Invalid("status must be confirmed or dismissed");
        }
        var name = ValidName(body.Name);
        if (body.Name is not null && name is null)
        {
            return InvalidName();
        }
        if (await segments.GetAsync(user!.UserId, segmentId, ct) is not var (segment, _))
        {
            return Missing("No such segment");
        }
        if (body.Status == GarminSegmentStore.Dismissed)
        {
            if (segment.Status != GarminSegmentStore.Proposed)
            {
                return Invalid("Only a proposal can be dismissed");
            }
            return await segments.RemoveAsync(user.UserId, segmentId, ct) ? NoContent() : Missing("No such segment");
        }
        if (body.Status == GarminSegmentStore.Confirmed && (name ?? segment.Name).Length == 0)
        {
            return InvalidName();
        }
        return await segments.UpdateAsync(user.UserId, segmentId, name, body.Status == GarminSegmentStore.Confirmed, ct)
            && await segments.GetAsync(user.UserId, segmentId, ct) is var (updated, _)
            ? Ok(ToOut(updated))
            : Missing("No such segment");
    }

    [HttpPut("segments/{segmentId:long}/line")]
    public async Task<IActionResult> ReplaceLine(long segmentId, [FromBody] GarminSegmentLineIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body is not { ActivityId: { } activityId, From: { } from, To: { } to })
        {
            return InvalidStretch();
        }
        if (await segments.GetAsync(user!.UserId, segmentId, ct) is not var (segment, _))
        {
            return Missing("No such segment");
        }
        if (segment.Status != GarminSegmentStore.Confirmed)
        {
            return Invalid("A proposal must be confirmed first");
        }
        var (stretch, refused) = await CutAsync(user.UserId, activityId, from, to, ct);
        if (stretch is not var (sport, line))
        {
            return refused!;
        }
        if (sport != segment.Sport)
        {
            return Invalid("The activity must be of the segment's sport");
        }
        var shape = new SegmentShape(segmentId, sport, line);
        var climb = SegmentGeometry.Climb(line.AltitudesMeters);
        if (!await segments.ReplaceLineAsync(user.UserId, shape, climb?.Gain, climb?.Loss, SegmentGeometry.AverageGrade(line), ct))
        {
            return Missing("No such segment");
        }
        await examiner.ExamineSegmentAsync(user.UserId, shape, SegmentExaminer.MaxActivitiesAtCreation, ct);
        await proposer.WithdrawAsync(user.UserId, sport, line, ct);
        return await DetailAsync(user.UserId, segmentId, ct) is { } detail ? Ok(detail) : Missing("No such segment");
    }

    [HttpDelete("segments/{segmentId:long}")]
    public async Task<IActionResult> Delete(long segmentId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await segments.RemoveAsync(user!.UserId, segmentId, ct) ? NoContent() : Missing("No such segment");
    }

    [HttpGet("activities/{activityId:long}/segments")]
    public async Task<IActionResult> OfActivity(long activityId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await activities.GetAsync(user!.UserId, activityId, ct) is null)
        {
            return Missing("No such activity");
        }
        var passes = await segments.OfActivityAsync(user.UserId, activityId, ct);
        var known = (await segments.ListAsync(user.UserId, null, ct)).ToDictionary(s => s.Id);
        return Ok(passes
            // A segment deleted between the two queries is left out
            .Where(r => known.ContainsKey(r.SegmentId))
            .Select(r => ToOut(known[r.SegmentId], r)));
    }

    /// <summary>The stretch between two points of an activity's track, with its segment sport; or why it cannot be a segment.</summary>
    private async Task<((string Sport, SegmentLine Line)? Stretch, IActionResult? Refused)> CutAsync(
        string userId, long activityId, int from, int to, CancellationToken ct)
    {
        if (await activities.GetAsync(userId, activityId, ct) is not var (activity, _))
        {
            return (null, Missing("No such activity"));
        }
        if (SegmentSports.Of(activity.TypeKey) is not { } sport)
        {
            return (null, Invalid("Activities of this type have no segments"));
        }
        if (await tracks.GetAsync(userId, activityId, ct) is not { } track)
        {
            return (null, Missing("No track for this activity"));
        }
        if (from < 0 || to <= from || to >= track.Seconds.Length)
        {
            return (null, Invalid("from and to must be two points of the track, in order"));
        }
        var line = SegmentGeometry.Cut(track, from, to);
        return line.LengthMeters < SegmentSports.MinLengthMeters
            ? (null, Invalid($"A segment must be at least {SegmentSports.MinLengthMeters} m long"))
            : ((sport, line), null);
    }

    private static GarminActivitySegmentOut ToOut(StoredSegment s, RankedPass r) => new(
        s.Id, s.Name, s.Sport, s.Kind, s.LengthMeters, s.AverageGrade,
        r.Pass.Number, r.Pass.StartTime, r.Pass.Seconds, r.Pass.MovingSeconds, r.Pass.AverageSpeedMps, r.Pass.AveragePowerWatts,
        r.Rank, r.Of, r.BehindSeconds);

    private ObjectResult Invalid(string detail) => Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: detail);

    private ObjectResult InvalidStretch() => Invalid("activity_id, from and to are required");

    private ObjectResult InvalidName() => Invalid($"name must have 1 to {MaxNameLength} characters");

    private ObjectResult Missing(string detail) => Problem(statusCode: StatusCodes.Status404NotFound, detail: detail);

    /// <summary>The name without spaces around it; null if nothing is left or it is too long.</summary>
    private static string? ValidName(string? name) => name?.Trim() is { Length: > 0 and <= MaxNameLength } valid ? valid : null;

    private async Task<GarminSegmentDetailOut?> DetailAsync(string userId, long id, CancellationToken ct)
    {
        if (await segments.GetAsync(userId, id, ct) is not var (segment, line))
        {
            return null;
        }
        var ranking = await segments.RankingAsync(userId, id, ct);
        return new GarminSegmentDetailOut(
            ToOut(segment),
            [.. line.Longitudes.Zip(line.Latitudes, (lon, lat) => new[] { lon, lat })],
            line.DistancesMeters,
            line.AltitudesMeters,
            [.. ranking.Select(r => new GarminSegmentPassOut(
                r.ActivityId, r.ActivityName, r.ActivityType, r.Pass.Number, r.Pass.StartTime, r.Pass.Seconds, r.Pass.MovingSeconds,
                r.Pass.DistanceMeters, r.Pass.AverageSpeedMps, r.Pass.AveragePowerWatts, r.Rank, r.BehindSeconds))]);
    }

    private async Task<IEnumerable<GarminListedSegmentOut>> WithLinesAsync(string userId, IReadOnlyList<StoredSegment> list, CancellationToken ct)
    {
        var lines = await segments.OutlinesAsync(userId, [.. list.Select(s => s.Id)], ct);
        return list
            // A segment deleted between the two queries is left out
            .Where(s => lines.ContainsKey(s.Id))
            .Select(s => new GarminListedSegmentOut(ToOut(s), lines[s.Id]));
    }

    private static GarminSegmentOut ToOut(StoredSegment s) => new(
        s.Id, s.Sport, s.Kind, s.Status, s.Name, s.LengthMeters, s.GainMeters, s.LossMeters, s.AverageGrade,
        s.Complete, s.CreatedAt, s.Passes, s.BestSeconds, s.LastPassAt);
}

/// <summary>The body of POST /api/garmin/segments: <c>from</c> and <c>to</c> are positions in the activity's track, from 0.</summary>
public sealed record GarminSegmentIn(
    [property: JsonPropertyName("activity_id")] long? ActivityId,
    [property: JsonPropertyName("from")] int? From,
    [property: JsonPropertyName("to")] int? To,
    [property: JsonPropertyName("name")] string? Name);

/// <summary>The body of PUT /api/garmin/segments/{segmentId}/line: a stretch as in <see cref="GarminSegmentIn"/>.</summary>
public sealed record GarminSegmentLineIn(
    [property: JsonPropertyName("activity_id")] long? ActivityId,
    [property: JsonPropertyName("from")] int? From,
    [property: JsonPropertyName("to")] int? To);

/// <summary>The body of PATCH /api/garmin/segments/{segmentId}: what is null stays as it is.</summary>
public sealed record GarminSegmentChangeIn(
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("status")] string? Status);

/// <summary>
/// A segment: lengths in metres, <c>average_grade</c> in percent, times in
/// seconds. A proposal has an empty <c>name</c>. <c>complete</c> is false while some past activity has not been
/// compared with it yet.
/// </summary>
public record GarminSegmentOut(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("sport")] string Sport,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("length_m")] double LengthMeters,
    [property: JsonPropertyName("gain_m")] double? GainMeters,
    [property: JsonPropertyName("loss_m")] double? LossMeters,
    [property: JsonPropertyName("average_grade")] double? AverageGrade,
    [property: JsonPropertyName("complete")] bool Complete,
    [property: JsonPropertyName("created_at")] DateTimeOffset CreatedAt,
    [property: JsonPropertyName("passes")] int Passes,
    [property: JsonPropertyName("best_s")] double? BestSeconds,
    [property: JsonPropertyName("last_pass_at")] DateTimeOffset? LastPassAt);

/// <summary>A segment of the list: <c>coordinates</c> is its line as [longitude, latitude], with only the points that bend it.</summary>
public sealed record GarminListedSegmentOut : GarminSegmentOut
{
    public GarminListedSegmentOut(GarminSegmentOut segment, double[][] coordinates) : base(segment) => Coordinates = coordinates;

    [JsonPropertyName("coordinates")] public double[][] Coordinates { get; }
}

/// <summary>
/// The list's fields, the line (<c>coordinates</c> as [longitude, latitude], with
/// distance and altitude aligned), and the passes, fastest first.
/// </summary>
public sealed record GarminSegmentDetailOut(
    [property: JsonIgnore] GarminSegmentOut Segment,
    [property: JsonPropertyName("coordinates")] double[][] Coordinates,
    [property: JsonPropertyName("distance_m")] double[] DistancesMeters,
    [property: JsonPropertyName("altitude_m")] double?[] AltitudesMeters,
    [property: JsonPropertyName("ranking")] GarminSegmentPassOut[] Ranking)
{
    [JsonPropertyName("id")] public long Id => Segment.Id;
    [JsonPropertyName("sport")] public string Sport => Segment.Sport;
    [JsonPropertyName("kind")] public string Kind => Segment.Kind;
    [JsonPropertyName("status")] public string Status => Segment.Status;
    [JsonPropertyName("name")] public string Name => Segment.Name;
    [JsonPropertyName("length_m")] public double LengthMeters => Segment.LengthMeters;
    [JsonPropertyName("gain_m")] public double? GainMeters => Segment.GainMeters;
    [JsonPropertyName("loss_m")] public double? LossMeters => Segment.LossMeters;
    [JsonPropertyName("average_grade")] public double? AverageGrade => Segment.AverageGrade;
    [JsonPropertyName("complete")] public bool Complete => Segment.Complete;
    [JsonPropertyName("created_at")] public DateTimeOffset CreatedAt => Segment.CreatedAt;
    [JsonPropertyName("passes")] public int Passes => Segment.Passes;
    [JsonPropertyName("best_s")] public double? BestSeconds => Segment.BestSeconds;
    [JsonPropertyName("last_pass_at")] public DateTimeOffset? LastPassAt => Segment.LastPassAt;
}

/// <summary>
/// A pass: <c>seconds</c> includes stops and gives the <c>rank</c>, <c>moving_s</c>
/// does not; <c>number</c> tells the laps of one activity apart; <c>behind_s</c>
/// is the gap from the best time.
/// </summary>
public sealed record GarminSegmentPassOut(
    [property: JsonPropertyName("activity_id")] long ActivityId,
    [property: JsonPropertyName("activity_name")] string? ActivityName,
    [property: JsonPropertyName("activity_type")] string? ActivityType,
    [property: JsonPropertyName("number")] int Number,
    [property: JsonPropertyName("start_time")] DateTimeOffset StartTime,
    [property: JsonPropertyName("seconds")] double Seconds,
    [property: JsonPropertyName("moving_s")] double MovingSeconds,
    [property: JsonPropertyName("distance_m")] double DistanceMeters,
    [property: JsonPropertyName("average_speed_mps")] double AverageSpeedMps,
    [property: JsonPropertyName("average_power_w")] double? AveragePowerWatts,
    [property: JsonPropertyName("rank")] int Rank,
    [property: JsonPropertyName("behind_s")] double BehindSeconds);

/// <summary>A pass of one activity: its segment, its figures, and its place among the <c>of</c> passes on that segment.</summary>
public sealed record GarminActivitySegmentOut(
    [property: JsonPropertyName("segment_id")] long SegmentId,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("sport")] string Sport,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("length_m")] double LengthMeters,
    [property: JsonPropertyName("average_grade")] double? AverageGrade,
    [property: JsonPropertyName("number")] int Number,
    [property: JsonPropertyName("start_time")] DateTimeOffset StartTime,
    [property: JsonPropertyName("seconds")] double Seconds,
    [property: JsonPropertyName("moving_s")] double MovingSeconds,
    [property: JsonPropertyName("average_speed_mps")] double AverageSpeedMps,
    [property: JsonPropertyName("average_power_w")] double? AveragePowerWatts,
    [property: JsonPropertyName("rank")] int Rank,
    [property: JsonPropertyName("of")] int Of,
    [property: JsonPropertyName("behind_s")] double BehindSeconds);
