using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>A segment to store; gain, loss and grade are null without altitudes.</summary>
public sealed record NewSegment(
    string Sport, string Kind, string Name, string Status, SegmentLine Line,
    double? GainMeters, double? LossMeters, double? AverageGrade);

/// <summary>
/// A segment with the summary of its passes. <c>Complete</c>: every past activity
/// has been compared with it.
/// </summary>
public sealed record StoredSegment(
    long Id, string Sport, string Kind, string Name, string Status,
    double LengthMeters, double? GainMeters, double? LossMeters, double? AverageGrade,
    bool Complete, DateTimeOffset CreatedAt, int Passes, double? BestSeconds, DateTimeOffset? LastPassAt);

/// <summary>What the matcher needs of a segment.</summary>
public sealed record SegmentShape(long Id, string Sport, SegmentLine Line);

/// <summary>
/// A pass with its place among the <c>Of</c> passes on the segment. Places and
/// gaps compare whole seconds: times that read the same share a place.
/// </summary>
public sealed record RankedPass(
    long SegmentId, long ActivityId, string? ActivityName, string? ActivityType,
    SegmentPass Pass, int Rank, int Of, double BehindSeconds);

/// <summary>
/// Each user's segments and passes. Every query runs in a transaction that sets
/// zonedose.user_id first, so the RLS policies show only that user's rows.
///
/// Passes are written by a request (a new segment), by the sync (a new track)
/// and by the hourly task, possibly at once. Writers of one user take turns on
/// an advisory lock, each replaces only the pairs of activity and segment it
/// compared, and writes nothing if the track was replaced meanwhile.
/// </summary>
public sealed class GarminSegmentStore : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly string _segments;
    private readonly string _passes;
    private readonly string _activities;
    private readonly string _tracks;

    public GarminSegmentStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _segments = GarminSegmentTable.Name(shellSettings);
        _passes = GarminSegmentTable.Passes(shellSettings);
        _activities = GarminActivityTable.Name(shellSettings);
        _tracks = GarminTrackTable.Name(shellSettings);
    }

    /// <summary>Stores a segment, with no passes yet and not complete; returns its id.</summary>
    public Task<long> AddAsync(string userId, NewSegment segment, DateTimeOffset now, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                INSERT INTO {_segments} (user_id, sport, kind, name, status, line, altitudes_m, distances_m,
                    length_m, gain_m, loss_m, average_grade, created_at)
                VALUES ($1, $2, $3, $4, $5,
                    ST_SetSRID(ST_MakeLine(ARRAY(
                        SELECT ST_MakePoint(p.lon, p.lat) FROM unnest($6::float8[], $7::float8[]) WITH ORDINALITY AS p(lon, lat, i) ORDER BY p.i)), 4326),
                    $8, $9, $10, $11, $12, $13, $14)
                RETURNING segment_id
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(segment.Sport);
            cmd.Parameters.AddWithValue(segment.Kind);
            cmd.Parameters.AddWithValue(segment.Name);
            cmd.Parameters.AddWithValue(segment.Status);
            cmd.Parameters.AddWithValue(segment.Line.Longitudes);
            cmd.Parameters.AddWithValue(segment.Line.Latitudes);
            cmd.Parameters.AddWithValue(segment.Line.AltitudesMeters);
            cmd.Parameters.AddWithValue(segment.Line.DistancesMeters);
            cmd.Parameters.AddWithValue(segment.Line.LengthMeters);
            AddNumber(cmd, segment.GainMeters);
            AddNumber(cmd, segment.LossMeters);
            AddNumber(cmd, segment.AverageGrade);
            cmd.Parameters.AddWithValue(now);
            return (long)(await cmd.ExecuteScalarAsync(ct))!;
        }, ct);

    /// <summary>The user's segments, of one sport if given, newest first.</summary>
    public Task<IReadOnlyList<StoredSegment>> ListAsync(string userId, string? sport, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                SELECT {Summary} {Source} WHERE s.user_id = $1 AND ($2::text IS NULL OR s.sport = $2)
                ORDER BY s.created_at DESC, s.segment_id DESC
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Text, Value = (object?)sport ?? DBNull.Value });
            return await ReadAllAsync(cmd, ReadSegment, ct);
        }, ct);

    public Task<(StoredSegment Segment, SegmentLine Line)?> GetAsync(string userId, long id, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                SELECT {Summary}, {Line} {Source}
                WHERE s.user_id = $1 AND s.segment_id = $2
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(id);
            await using var r = await cmd.ExecuteReaderAsync(ct);
            return await r.ReadAsync(ct) ? ((StoredSegment, SegmentLine)?)(ReadSegment(r), ReadLine(r, 14)) : null;
        }, ct);

    /// <summary>False if the user has no such segment.</summary>
    public Task<bool> RenameAsync(string userId, long id, string name, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"UPDATE {_segments} SET name = $3 WHERE user_id = $1 AND segment_id = $2", conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(id);
            cmd.Parameters.AddWithValue(name);
            return await cmd.ExecuteNonQueryAsync(ct) == 1;
        }, ct);

    /// <summary>Deletes a segment and its passes; false if the user has no such segment.</summary>
    public Task<bool> DeleteAsync(string userId, long id, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"DELETE FROM {_segments} WHERE user_id = $1 AND segment_id = $2", conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(id);
            return await cmd.ExecuteNonQueryAsync(ct) == 1;
        }, ct);

    /// <summary>The segments of a sport that count passes: all but the dismissed ones.</summary>
    public Task<IReadOnlyList<SegmentShape>> ShapesAsync(string userId, string sport, CancellationToken ct) =>
        ShapesAsync(userId, "s.sport = $2", sport, ct);

    /// <summary>The segments some past activity has not been compared with yet.</summary>
    public Task<IReadOnlyList<SegmentShape>> IncompleteAsync(string userId, CancellationToken ct) =>
        ShapesAsync(userId, "NOT s.complete", null, ct);

    private Task<IReadOnlyList<SegmentShape>> ShapesAsync(string userId, string condition, string? parameter, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                SELECT s.segment_id, s.sport, {Line} FROM {_segments} s
                WHERE s.user_id = $1 AND s.status <> 'dismissed' AND {condition}
                ORDER BY s.segment_id
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            if (parameter is not null)
            {
                cmd.Parameters.AddWithValue(parameter);
            }
            return await ReadAllAsync(cmd, r => new SegmentShape(r.GetInt64(0), r.GetString(1), ReadLine(r, 2)), ct);
        }, ct);

    public Task SetCompleteAsync(string userId, long id, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"UPDATE {_segments} SET complete = true WHERE user_id = $1 AND segment_id = $2", conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(id);
            return await cmd.ExecuteNonQueryAsync(ct);
        }, ct);

    /// <summary>
    /// The activities of the given Garmin types worth comparing with a segment,
    /// newest first: those whose track crosses a small box around its start and
    /// one around its end. Cheap, and it leaves out almost everything that went
    /// elsewhere; the matcher decides on the rest.
    /// </summary>
    public Task<IReadOnlyList<long>> CandidatesAsync(
        string userId, SegmentShape segment, string[] types, double toleranceMeters, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                SELECT a.activity_id
                FROM {_activities} a JOIN {_tracks} t ON t.user_id = a.user_id AND t.activity_id = a.activity_id
                WHERE a.user_id = $1 AND a.track_status = 'stored' AND coalesce(a.type_key, '') = ANY($2)
                  AND ST_Intersects(t.track, ST_Expand(ST_SetSRID(ST_MakePoint($3, $4), 4326), $5, $6))
                  AND ST_Intersects(t.track, ST_Expand(ST_SetSRID(ST_MakePoint($7, $8), 4326), $5, $6))
                ORDER BY a.start_time DESC, a.activity_id DESC
                """, conn, tx);
            const double metersPerDegree = TrackDistance.EarthRadiusMeters * Math.PI / 180;
            var line = segment.Line;
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(types);
            cmd.Parameters.AddWithValue(line.Longitudes[0]);
            cmd.Parameters.AddWithValue(line.Latitudes[0]);
            cmd.Parameters.AddWithValue(toleranceMeters / (metersPerDegree * Math.Cos(line.Latitudes[0] * Math.PI / 180)));
            cmd.Parameters.AddWithValue(toleranceMeters / metersPerDegree);
            cmd.Parameters.AddWithValue(line.Longitudes[^1]);
            cmd.Parameters.AddWithValue(line.Latitudes[^1]);
            return await ReadAllAsync(cmd, r => r.GetInt64(0), ct);
        }, ct);

    /// <summary>
    /// Replaces the activity's passes on the segments given as keys (an empty list:
    /// none), all found on the track stored at <paramref name="trackStoredAt"/>.
    /// </summary>
    public Task SavePassesAsync(
        string userId, long activityId, DateTimeOffset trackStoredAt,
        IReadOnlyDictionary<long, IReadOnlyList<SegmentPass>> passes, CancellationToken ct) =>
        AsUserAsync(userId, (conn, tx) => WritePassesAsync(conn, tx, userId, activityId, trackStoredAt, passes, ct), ct);

    /// <summary>
    /// The same after comparing the activity with every segment of its sport
    /// (null: it has none): also deletes its passes on segments of other sports,
    /// and records what it was examined with.
    /// </summary>
    public Task SaveExaminedAsync(
        string userId, long activityId, string typeKey, string? sport, DateTimeOffset trackStoredAt,
        IReadOnlyDictionary<long, IReadOnlyList<SegmentPass>> passes, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            if (!await WritePassesAsync(conn, tx, userId, activityId, trackStoredAt, passes, ct))
            {
                return false;
            }
            await using var cmd = new NpgsqlCommand($"""
                DELETE FROM {_passes} p USING {_segments} s
                WHERE p.user_id = $1 AND p.activity_id = $2 AND s.user_id = p.user_id AND s.segment_id = p.segment_id
                  AND s.sport IS DISTINCT FROM $3;
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(activityId);
            cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Text, Value = (object?)sport ?? DBNull.Value });
            await cmd.ExecuteNonQueryAsync(ct);
            await using var mark = new NpgsqlCommand($"""
                UPDATE {_activities} SET segments_rules = $3, segments_track_at = $4, segments_type = $5
                WHERE user_id = $1 AND activity_id = $2
                """, conn, tx);
            mark.Parameters.AddWithValue(userId);
            mark.Parameters.AddWithValue(activityId);
            mark.Parameters.AddWithValue(SegmentSports.RulesVersion);
            mark.Parameters.AddWithValue(trackStoredAt);
            mark.Parameters.AddWithValue(typeKey);
            await mark.ExecuteNonQueryAsync(ct);
            return true;
        }, ct);

    /// <summary>
    /// Deletes the passes of activities whose track is gone: edited on Garmin, and
    /// then without a file, with one that cannot be read, or without a position.
    /// The old track stays stored, but it is not that activity's any more.
    /// </summary>
    public Task DropTracklessAsync(string userId, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await TakeTurnAsync(conn, tx, userId, ct);
            await using var cmd = new NpgsqlCommand($"""
                DELETE FROM {_passes} p USING {_activities} a
                WHERE p.user_id = $1 AND a.user_id = p.user_id AND a.activity_id = p.activity_id
                  AND (a.track_status <> 'stored' OR (a.track_status IS NULL AND a.start_lat IS NULL))
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            return await cmd.ExecuteNonQueryAsync(ct);
        }, ct);

    /// <summary>Writers of one user's passes wait for each other, until the transaction ends.</summary>
    private static async Task TakeTurnAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, CancellationToken ct)
    {
        await using var turn = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", conn, tx);
        turn.Parameters.AddWithValue(userId);
        await turn.ExecuteNonQueryAsync(ct);
    }

    private async Task<bool> WritePassesAsync(
        NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, DateTimeOffset trackStoredAt,
        IReadOnlyDictionary<long, IReadOnlyList<SegmentPass>> passes, CancellationToken ct)
    {
        await TakeTurnAsync(conn, tx, userId, ct);
        // FOR SHARE: the track cannot be replaced, nor the activity deleted, until this commits
        await using (var current = new NpgsqlCommand(
            $"SELECT 1 FROM {_tracks} WHERE user_id = $1 AND activity_id = $2 AND created_at = $3 FOR SHARE", conn, tx))
        {
            current.Parameters.AddWithValue(userId);
            current.Parameters.AddWithValue(activityId);
            current.Parameters.AddWithValue(trackStoredAt);
            if (await current.ExecuteScalarAsync(ct) is null)
            {
                return false;
            }
        }
        await using (var delete = new NpgsqlCommand(
            $"DELETE FROM {_passes} WHERE user_id = $1 AND activity_id = $2 AND segment_id = ANY($3)", conn, tx))
        {
            delete.Parameters.AddWithValue(userId);
            delete.Parameters.AddWithValue(activityId);
            delete.Parameters.AddWithValue(passes.Keys.ToArray());
            await delete.ExecuteNonQueryAsync(ct);
        }
        foreach (var (segmentId, found) in passes)
        {
            foreach (var pass in found)
            {
                // From the segments table, so nothing is written for one deleted meanwhile
                await using var insert = new NpgsqlCommand($"""
                    INSERT INTO {_passes} (user_id, segment_id, activity_id, number, start_time, seconds, moving_s,
                        distance_m, average_speed_mps, average_power_w)
                    SELECT user_id, segment_id, $3, $4, $5, $6, $7, $8, $9, $10 FROM {_segments}
                    WHERE user_id = $1 AND segment_id = $2 FOR SHARE
                    """, conn, tx);
                insert.Parameters.AddWithValue(userId);
                insert.Parameters.AddWithValue(segmentId);
                insert.Parameters.AddWithValue(activityId);
                insert.Parameters.AddWithValue(pass.Number);
                insert.Parameters.AddWithValue(pass.StartTime);
                insert.Parameters.AddWithValue(pass.Seconds);
                insert.Parameters.AddWithValue(pass.MovingSeconds);
                insert.Parameters.AddWithValue(pass.DistanceMeters);
                insert.Parameters.AddWithValue(pass.AverageSpeedMps);
                AddNumber(insert, pass.AveragePowerWatts);
                await insert.ExecuteNonQueryAsync(ct);
            }
        }
        return true;
    }

    /// <summary>
    /// Activities with a track that were never examined, or whose track, sport or
    /// rules have changed since; newest first.
    /// </summary>
    public Task<IReadOnlyList<long>> PendingAsync(string userId, int max, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                SELECT a.activity_id
                FROM {_activities} a JOIN {_tracks} t ON t.user_id = a.user_id AND t.activity_id = a.activity_id
                WHERE a.user_id = $1 AND a.track_status = 'stored'
                  AND (a.segments_rules IS DISTINCT FROM $2 OR a.segments_track_at IS DISTINCT FROM t.created_at
                    OR a.segments_type IS DISTINCT FROM coalesce(a.type_key, ''))
                ORDER BY a.start_time DESC, a.activity_id DESC LIMIT $3
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(SegmentSports.RulesVersion);
            cmd.Parameters.AddWithValue(max);
            return await ReadAllAsync(cmd, r => r.GetInt64(0), ct);
        }, ct);

    /// <summary>Every pass on a segment, fastest first.</summary>
    public Task<IReadOnlyList<RankedPass>> RankingAsync(string userId, long segmentId, CancellationToken ct) =>
        RankedAsync(userId, "r.segment_id = $2", "r.place, r.start_time", segmentId, ct);

    /// <summary>The passes of one activity on all its segments, in the order they were covered, each with its place on its segment.</summary>
    public Task<IReadOnlyList<RankedPass>> OfActivityAsync(string userId, long activityId, CancellationToken ct) =>
        RankedAsync(userId, "r.activity_id = $2", "r.start_time, r.segment_id", activityId, ct);

    private Task<IReadOnlyList<RankedPass>> RankedAsync(string userId, string condition, string order, long id, CancellationToken ct) =>
        AsUserAsync(userId, async (conn, tx) =>
        {
            await using var cmd = new NpgsqlCommand($"""
                SELECT r.segment_id, r.activity_id, a.name, a.type_key, r.number, r.start_time, r.seconds, r.moving_s,
                       r.distance_m, r.average_speed_mps, r.average_power_w, r.place, r.places, r.behind
                FROM (
                    SELECT p.*,
                           (rank() OVER (PARTITION BY p.segment_id ORDER BY round(p.seconds)))::int AS place,
                           (count(*) OVER (PARTITION BY p.segment_id))::int AS places,
                           round(p.seconds) - min(round(p.seconds)) OVER (PARTITION BY p.segment_id) AS behind
                    FROM {_passes} p JOIN {_segments} s ON s.user_id = p.user_id AND s.segment_id = p.segment_id
                    WHERE p.user_id = $1 AND s.status <> 'dismissed'
                ) r
                JOIN {_activities} a ON a.user_id = r.user_id AND a.activity_id = r.activity_id
                WHERE {condition}
                ORDER BY {order}, r.number
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(id);
            return await ReadAllAsync(cmd, r => new RankedPass(
                r.GetInt64(0), r.GetInt64(1), r.IsDBNull(2) ? null : r.GetString(2), r.IsDBNull(3) ? null : r.GetString(3),
                new SegmentPass(r.GetInt32(4), r.GetFieldValue<DateTimeOffset>(5), r.GetDouble(6), r.GetDouble(7), r.GetDouble(8), r.GetDouble(9), Number(r, 10)),
                r.GetInt32(11), r.GetInt32(12), r.GetDouble(13)), ct);
        }, ct);

    /// <summary>Columns 0 to 13: a segment with its passes summed up (see <see cref="Source"/>).</summary>
    private const string Summary = """
        s.segment_id, s.sport, s.kind, s.name, s.status, s.length_m, s.gain_m, s.loss_m, s.average_grade,
        s.complete, s.created_at, p.passes, p.best, p.latest
        """;

    private string Source => $"""
        FROM {_segments} s CROSS JOIN LATERAL (
            SELECT count(*)::int AS passes, min(seconds) AS best, max(start_time) AS latest
            FROM {_passes} WHERE user_id = s.user_id AND segment_id = s.segment_id
        ) p
        """;

    private const string Line = """
        ARRAY(SELECT ST_X(d.geom) FROM ST_DumpPoints(s.line) d ORDER BY d.path),
        ARRAY(SELECT ST_Y(d.geom) FROM ST_DumpPoints(s.line) d ORDER BY d.path),
        s.altitudes_m, s.distances_m
        """;

    private static StoredSegment ReadSegment(NpgsqlDataReader r) => new(
        r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetString(4),
        r.GetDouble(5), Number(r, 6), Number(r, 7), Number(r, 8),
        r.GetBoolean(9), r.GetFieldValue<DateTimeOffset>(10), r.GetInt32(11), Number(r, 12),
        r.IsDBNull(13) ? null : r.GetFieldValue<DateTimeOffset>(13));

    private static SegmentLine ReadLine(NpgsqlDataReader r, int i) => new(
        r.GetFieldValue<double[]>(i), r.GetFieldValue<double[]>(i + 1), r.GetFieldValue<double?[]>(i + 2), r.GetFieldValue<double[]>(i + 3));

    private static double? Number(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDouble(i);

    private static void AddNumber(NpgsqlCommand cmd, double? value) =>
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Double, Value = (object?)value ?? DBNull.Value });

    private static async Task<IReadOnlyList<T>> ReadAllAsync<T>(NpgsqlCommand cmd, Func<NpgsqlDataReader, T> read, CancellationToken ct)
    {
        var list = new List<T>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
        {
            list.Add(read(r));
        }
        return list;
    }

    /// <summary>One transaction in which the RLS policies show the user's rows, committed at the end.</summary>
    private async Task<T> AsUserAsync<T>(string userId, Func<NpgsqlConnection, NpgsqlTransaction, Task<T>> work, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        var result = await work(conn, tx);
        await tx.CommitAsync(ct);
        return result;
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
