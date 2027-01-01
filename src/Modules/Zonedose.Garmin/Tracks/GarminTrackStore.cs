using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Activities;

namespace Zonedose.Garmin.Tracks;

/// <summary>A stored track, point by point (the arrays are aligned).</summary>
public sealed record StoredTrack(
    long ActivityId,
    DateTimeOffset StartedAt,
    double[] Longitudes,
    double[] Latitudes,
    double[] Seconds,
    double?[] AltitudesMeters,
    int?[] HeartRates,
    double?[] DistancesMeters,
    double?[] SpeedsMetersPerSecond,
    int?[] PowersWatts,
    double?[] CadencesRpm)
{
    /// <summary>When this track was stored: another value means it was fetched again since.</summary>
    public DateTimeOffset StoredAt { get; init; }
}

/// <summary>
/// What an activity without a track measured over time (the arrays are aligned).
/// All empty when its file was read and had nothing, or there is no file.
/// </summary>
public sealed record StoredMeasures(
    long ActivityId,
    double[] Seconds,
    int?[] HeartRates,
    double?[] DistancesMeters,
    double?[] SpeedsMetersPerSecond,
    int?[] PowersWatts,
    double?[] CadencesRpm);

/// <summary>A stored lap: its figures, and when it starts on the clock of the activity's track or measures.</summary>
public sealed record StoredLap(int Number, double StartSeconds, double ElapsedSeconds) : LapFigures;

/// <summary>The laps of an activity. Pending when Garmin counts some and the file was not read for them yet.</summary>
public sealed record StoredLaps(bool Pending, IReadOnlyList<StoredLap> Laps, int? ChosenWarmup)
{
    /// <summary>
    /// How many laps from the start are warm-up: those the person chose, otherwise
    /// those the file calls so. A lap always remains, even if the file changed since.
    /// </summary>
    public int Warmup
    {
        get
        {
            if (ChosenWarmup is { } chosen)
            {
                return Math.Clamp(chosen, 0, Math.Max(Laps.Count - 1, 0));
            }
            var said = Laps.TakeWhile(l => l.Intensity == "warmup").Count();
            // A file that calls everything warm-up does not tell a part from the rest
            return said < Laps.Count ? said : 0;
        }
    }
}

/// <summary>A file to download: never read, or read before the laps were kept (<paramref name="LapsOnly"/>).</summary>
public sealed record PendingFile(long ActivityId, bool LapsOnly);

/// <summary>
/// Each user's GPS tracks, the measures of the activities without one, and the laps of both. Every query runs in a transaction that sets
/// zonedose.user_id first, so the RLS policies show only that user's rows.
/// </summary>
public sealed class GarminTrackStore : IAsyncDisposable
{
    public const string Stored = "stored";
    public const string None = "none";
    public const string Unreadable = "unreadable";

    private readonly NpgsqlDataSource _dataSource;
    private readonly AccountLock _account;
    private readonly string _table;
    private readonly string _measures;
    private readonly string _laps;
    private readonly string _activities;

    public GarminTrackStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _account = new AccountLock(shellSettings);
        _table = GarminTrackTable.Name(shellSettings);
        _measures = GarminTrackTable.Measures(shellSettings);
        _laps = GarminTrackTable.Laps(shellSettings);
        _activities = GarminActivityTable.Name(shellSettings);
    }

    /// <summary>
    /// Whether an activity <c>a</c> has laps still to be read. Garmin's summary
    /// counts them: a single lap is the whole activity, not worth a download.
    /// </summary>
    private const string LapsPending = """
        (NOT a.laps_read AND CASE WHEN jsonb_typeof(a.summary->'lapCount') = 'number' THEN (a.summary->>'lapCount')::numeric > 1 ELSE false END)
        """;

    /// <summary>
    /// Activities whose file has not been fetched yet, newest first. Indoor ones
    /// too: they have no track, but the file has their heart rate and the rest.
    /// Then those whose file was read before the laps were kept.
    /// </summary>
    public async Task<IReadOnlyList<PendingFile>> PendingAsync(string userId, int max, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT a.activity_id, a.track_status IS NOT NULL FROM {_activities} a
            WHERE a.user_id = $1 AND (a.track_status IS NULL OR {LapsPending})
            ORDER BY a.track_status IS NOT NULL, a.start_time DESC LIMIT $2
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(max);
        var files = new List<PendingFile>();
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
            {
                files.Add(new PendingFile(reader.GetInt64(0), reader.GetBoolean(1)));
            }
        }
        await tx.CommitAsync(ct);
        return files;
    }

    /// <summary>
    /// Stores the track (needs two points to be a line) or, without one, what the
    /// watch measured; and the laps. True if a track was stored, false if marked as having none.
    /// </summary>
    public async Task<bool> SaveAsync(string userId, long activityId, FitRecording recording, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
        // What an earlier version of the file had
        await DeleteMeasuresAsync(conn, tx, userId, activityId, ct);
        var points = recording.Points;
        var stored = points.Count >= 2;
        if (stored)
        {
            var start = points[0].Time;
            await using var insert = new NpgsqlCommand($"""
                INSERT INTO {_table} (user_id, activity_id, started_at, track, altitudes_m, heart_rates,
                    distances_m, speeds_mps, powers_w, cadences_rpm, created_at)
                VALUES ($1, $2, $3, ST_GeomFromText($4, 4326), $5, $6, $7, $8, $9, $10, $11)
                ON CONFLICT (user_id, activity_id) DO UPDATE SET started_at = EXCLUDED.started_at, track = EXCLUDED.track,
                    altitudes_m = EXCLUDED.altitudes_m, heart_rates = EXCLUDED.heart_rates,
                    distances_m = EXCLUDED.distances_m, speeds_mps = EXCLUDED.speeds_mps,
                    powers_w = EXCLUDED.powers_w, cadences_rpm = EXCLUDED.cadences_rpm, created_at = EXCLUDED.created_at
                """, conn, tx);
            insert.Parameters.AddWithValue(userId);
            insert.Parameters.AddWithValue(activityId);
            insert.Parameters.AddWithValue(start);
            insert.Parameters.AddWithValue(Wkt(points, start));
            insert.Parameters.AddWithValue(points.Select(p => p.AltitudeMeters).ToArray());
            insert.Parameters.AddWithValue(points.Select(p => p.HeartRate).ToArray());
            insert.Parameters.AddWithValue(points.Select(p => p.DistanceMeters).ToArray());
            insert.Parameters.AddWithValue(points.Select(p => p.SpeedMetersPerSecond).ToArray());
            insert.Parameters.AddWithValue(points.Select(p => p.PowerWatts).ToArray());
            insert.Parameters.AddWithValue(points.Select(p => p.CadenceRpm).ToArray());
            insert.Parameters.AddWithValue(now);
            await insert.ExecuteNonQueryAsync(ct);
        }
        else if (recording.Measures.Any(m => m.HasValues))
        {
            await InsertMeasuresAsync(conn, tx, userId, activityId, recording.Measures, now, ct);
        }
        await ReplaceLapsAsync(conn, tx, userId, activityId, recording, ct);
        await SetStatusAsync(conn, tx, userId, activityId, stored ? Stored : None, ct);
        await tx.CommitAsync(ct);
        return stored;
    }

    /// <summary>
    /// Stores only the laps of a file whose track or measures are already here:
    /// those stay as they are, and the track is not examined again for segments.
    /// </summary>
    public async Task SaveLapsAsync(string userId, long activityId, FitRecording recording, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
        await ReplaceLapsAsync(conn, tx, userId, activityId, recording, ct);
        await SetLapsReadAsync(conn, tx, userId, activityId, ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>There is no file to read the laps from, or it is unreadable: not asked again.</summary>
    public async Task MarkLapsReadAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await SetLapsReadAsync(conn, tx, userId, activityId, ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>The laps of an activity, in order; null if there is no such activity.</summary>
    public async Task<StoredLaps?> LapsAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT {LapsPending}, l.lap, l.start_s, l.elapsed_s, l.timer_s, l.distance_m, l.average_hr, l.max_hr,
                   l.average_w, l.max_w, l.cadence_rpm, l.ascent_m, l.descent_m, l.intensity, a.warmup_laps
            FROM {_activities} a
            LEFT JOIN {_laps} l ON l.user_id = a.user_id AND l.activity_id = a.activity_id
            WHERE a.user_id = $1 AND a.activity_id = $2
            ORDER BY l.lap
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        bool? pending = null;
        int? warmup = null;
        var laps = new List<StoredLap>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            double? Number(int i) => r.IsDBNull(i) ? null : r.GetDouble(i);
            int? Whole(int i) => r.IsDBNull(i) ? null : r.GetInt32(i);
            while (await r.ReadAsync(ct))
            {
                pending = r.GetBoolean(0);
                warmup = Whole(14);
                if (r.IsDBNull(1))
                {
                    continue;
                }
                laps.Add(new StoredLap(r.GetInt32(1), r.GetDouble(2), r.GetDouble(3))
                {
                    TimerSeconds = Number(4),
                    DistanceMeters = Number(5),
                    AverageHeartRate = Whole(6),
                    MaxHeartRate = Whole(7),
                    AveragePowerWatts = Whole(8),
                    MaxPowerWatts = Whole(9),
                    AverageCadenceRpm = Number(10),
                    AscentMeters = Whole(11),
                    DescentMeters = Whole(12),
                    Intensity = r.IsDBNull(13) ? null : r.GetString(13),
                });
            }
        }
        await tx.CommitAsync(ct);
        return pending is { } p ? new StoredLaps(p, laps, warmup) : null;
    }

    /// <summary>Remembers how many laps from the start are warm-up; false if there is no such activity.</summary>
    public async Task<bool> SetWarmupAsync(string userId, long activityId, int laps, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"UPDATE {_activities} SET warmup_laps = $3 WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        cmd.Parameters.AddWithValue(laps);
        var changed = await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return changed == 1;
    }

    /// <summary>Marks the activity as having no track (no file) or an unreadable one, so it is not fetched again.</summary>
    public async Task MarkAsync(string userId, long activityId, string status, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await DeleteMeasuresAsync(conn, tx, userId, activityId, ct);
        await DeleteLapsAsync(conn, tx, userId, activityId, ct);
        await SetStatusAsync(conn, tx, userId, activityId, status, ct);
        await tx.CommitAsync(ct);
    }

    public async Task<StoredTrack?> GetAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT started_at, altitudes_m, heart_rates, distances_m, speeds_mps, powers_w, cadences_rpm,
                   ARRAY(SELECT ST_X(d.geom) FROM ST_DumpPoints(track) d ORDER BY d.path),
                   ARRAY(SELECT ST_Y(d.geom) FROM ST_DumpPoints(track) d ORDER BY d.path),
                   ARRAY(SELECT ST_M(d.geom) FROM ST_DumpPoints(track) d ORDER BY d.path),
                   created_at
            FROM {_table} WHERE user_id = $1 AND activity_id = $2
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        StoredTrack? track = null;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (await r.ReadAsync(ct))
            {
                var count = r.GetFieldValue<double[]>(7).Length;
                track = new StoredTrack(activityId, r.GetFieldValue<DateTimeOffset>(0),
                    r.GetFieldValue<double[]>(7), r.GetFieldValue<double[]>(8), r.GetFieldValue<double[]>(9),
                    r.GetFieldValue<double?[]>(1), r.GetFieldValue<int?[]>(2),
                    Aligned<double?>(r, 3, count), Aligned<double?>(r, 4, count), Aligned<int?>(r, 5, count), Aligned<double?>(r, 6, count))
                {
                    StoredAt = r.GetFieldValue<DateTimeOffset>(10),
                };
            }
        }
        await tx.CommitAsync(ct);
        return track;
    }

    /// <summary>
    /// The measures of an activity without a track; null if it has a track, if its
    /// file has not been fetched yet, or if there is no such activity.
    /// </summary>
    public async Task<StoredMeasures?> MeasuresAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT m.seconds, m.heart_rates, m.distances_m, m.speeds_mps, m.powers_w, m.cadences_rpm
            FROM {_activities} a LEFT JOIN {_measures} m ON m.user_id = a.user_id AND m.activity_id = a.activity_id
            WHERE a.user_id = $1 AND a.activity_id = $2
              AND (m.activity_id IS NOT NULL OR a.track_status IN ('{None}', '{Unreadable}'))
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        StoredMeasures? measures = null;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (await r.ReadAsync(ct))
            {
                measures = r.IsDBNull(0)
                    ? new StoredMeasures(activityId, [], [], [], [], [], [])
                    : new StoredMeasures(activityId, r.GetFieldValue<double[]>(0), r.GetFieldValue<int?[]>(1), r.GetFieldValue<double?[]>(2),
                        r.GetFieldValue<double?[]>(3), r.GetFieldValue<int?[]>(4), r.GetFieldValue<double?[]>(5));
            }
        }
        await tx.CommitAsync(ct);
        return measures;
    }

    /// <summary>When the activity's track was stored, without reading it; null if there is none.</summary>
    public async Task<DateTimeOffset?> StoredAtAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"SELECT created_at FROM {_table} WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        var at = await cmd.ExecuteScalarAsync(ct);
        await tx.CommitAsync(ct);
        return at is DateTime stored ? new DateTimeOffset(stored, TimeSpan.Zero) : null;
    }

    /// <summary>A per-point array, or all nulls for a track stored before the column existed.</summary>
    private static T[] Aligned<T>(NpgsqlDataReader r, int i, int count) => r.IsDBNull(i) ? new T[count] : r.GetFieldValue<T[]>(i);

    private async Task InsertMeasuresAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId,
        IReadOnlyList<MeasurePoint> points, DateTimeOffset now, CancellationToken ct)
    {
        var start = points[0].Time;
        await using var insert = new NpgsqlCommand($"""
            INSERT INTO {_measures} (user_id, activity_id, seconds, heart_rates, distances_m, speeds_mps, powers_w, cadences_rpm, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            """, conn, tx);
        insert.Parameters.AddWithValue(userId);
        insert.Parameters.AddWithValue(activityId);
        insert.Parameters.AddWithValue(points.Select(p => (p.Time - start).TotalSeconds).ToArray());
        insert.Parameters.AddWithValue(points.Select(p => p.HeartRate).ToArray());
        insert.Parameters.AddWithValue(points.Select(p => p.DistanceMeters).ToArray());
        insert.Parameters.AddWithValue(points.Select(p => p.SpeedMetersPerSecond).ToArray());
        insert.Parameters.AddWithValue(points.Select(p => p.PowerWatts).ToArray());
        insert.Parameters.AddWithValue(points.Select(p => p.CadenceRpm).ToArray());
        insert.Parameters.AddWithValue(now);
        await insert.ExecuteNonQueryAsync(ct);
    }

    /// <summary>
    /// The laps start from the same moment as the series they are looked up in:
    /// the first point of the track, or the first measure without one.
    /// </summary>
    private async Task ReplaceLapsAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, FitRecording recording, CancellationToken ct)
    {
        await DeleteLapsAsync(conn, tx, userId, activityId, ct);
        if (recording.Laps.Count == 0)
        {
            return;
        }
        var zero = recording.Points.Count >= 2 ? recording.Points[0].Time
            : recording.Measures.Count > 0 ? recording.Measures[0].Time
            : recording.Laps[0].Start;
        foreach (var (index, lap) in recording.Laps.OrderBy(l => l.Start).Index())
        {
            await using var insert = new NpgsqlCommand($"""
                INSERT INTO {_laps} (user_id, activity_id, lap, start_s, elapsed_s, timer_s, distance_m, average_hr, max_hr,
                    average_w, max_w, cadence_rpm, ascent_m, descent_m, intensity)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
                """, conn, tx);
            insert.Parameters.AddWithValue(userId);
            insert.Parameters.AddWithValue(activityId);
            insert.Parameters.AddWithValue(index + 1);
            insert.Parameters.AddWithValue((lap.Start - zero).TotalSeconds);
            insert.Parameters.AddWithValue(lap.ElapsedSeconds);
            foreach (var number in new[] { lap.TimerSeconds, lap.DistanceMeters })
            {
                insert.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Double, Value = (object?)number ?? DBNull.Value });
            }
            foreach (var number in new[] { lap.AverageHeartRate, lap.MaxHeartRate, lap.AveragePowerWatts, lap.MaxPowerWatts })
            {
                insert.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Integer, Value = (object?)number ?? DBNull.Value });
            }
            insert.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Double, Value = (object?)lap.AverageCadenceRpm ?? DBNull.Value });
            foreach (var number in new[] { lap.AscentMeters, lap.DescentMeters })
            {
                insert.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Integer, Value = (object?)number ?? DBNull.Value });
            }
            insert.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Text, Value = (object?)lap.Intensity ?? DBNull.Value });
            await insert.ExecuteNonQueryAsync(ct);
        }
    }

    private async Task DeleteLapsAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"DELETE FROM {_laps} WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private async Task SetLapsReadAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"UPDATE {_activities} SET laps_read = true WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private async Task DeleteMeasuresAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"DELETE FROM {_measures} WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    /// <summary>Where the file stands. Whatever became of it, its laps were read with the rest.</summary>
    private async Task SetStatusAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, string status, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"UPDATE {_activities} SET track_status = $3, laps_read = true WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        cmd.Parameters.AddWithValue(status);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    /// <summary>LINESTRING M (lon lat seconds, ...), with invariant number formatting.</summary>
    private static string Wkt(IReadOnlyList<TrackPoint> points, DateTimeOffset start)
    {
        var wkt = new StringBuilder("LINESTRING M (", 14 + points.Count * 40);
        for (var i = 0; i < points.Count; i++)
        {
            if (i > 0)
            {
                wkt.Append(", ");
            }
            var p = points[i];
            wkt.Append(p.Longitude.ToString("R", CultureInfo.InvariantCulture)).Append(' ')
               .Append(p.Latitude.ToString("R", CultureInfo.InvariantCulture)).Append(' ')
               .Append((p.Time - start).TotalSeconds.ToString("R", CultureInfo.InvariantCulture));
        }
        return wkt.Append(')').ToString();
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
