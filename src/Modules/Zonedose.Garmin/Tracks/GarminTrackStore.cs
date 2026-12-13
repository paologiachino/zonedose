using System.Globalization;
using System.Text;
using Npgsql;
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
/// Each user's GPS tracks. Every query runs in a transaction that sets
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
    private readonly string _activities;

    public GarminTrackStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _account = new AccountLock(shellSettings);
        _table = GarminTrackTable.Name(shellSettings);
        _activities = GarminActivityTable.Name(shellSettings);
    }

    /// <summary>
    /// Activities whose track has not been fetched yet, newest first. Only those
    /// with a start position: indoor activities have no track to fetch.
    /// </summary>
    public async Task<IReadOnlyList<long>> PendingAsync(string userId, int max, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT activity_id FROM {_activities}
            WHERE user_id = $1 AND track_status IS NULL AND start_lat IS NOT NULL
            ORDER BY start_time DESC LIMIT $2
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(max);
        var ids = new List<long>();
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
            {
                ids.Add(reader.GetInt64(0));
            }
        }
        await tx.CommitAsync(ct);
        return ids;
    }

    /// <summary>Stores the track (needs two points to be a line); true if stored, false if marked as having none.</summary>
    public async Task<bool> SaveAsync(string userId, long activityId, IReadOnlyList<TrackPoint> points, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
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
        await SetStatusAsync(conn, tx, userId, activityId, stored ? Stored : None, ct);
        await tx.CommitAsync(ct);
        return stored;
    }

    /// <summary>Marks the activity as having no track (no file) or an unreadable one, so it is not fetched again.</summary>
    public async Task MarkAsync(string userId, long activityId, string status, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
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

    private async Task SetStatusAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string userId, long activityId, string status, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"UPDATE {_activities} SET track_status = $3 WHERE user_id = $1 AND activity_id = $2", conn, tx);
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
