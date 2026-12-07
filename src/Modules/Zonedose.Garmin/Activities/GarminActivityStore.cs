using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Api;

namespace Zonedose.Garmin.Activities;

/// <summary>An activity as Zonedose keeps it.</summary>
public sealed record StoredActivity(
    long Id,
    string? Name,
    string? TypeKey,
    DateTimeOffset StartTime,
    double? DurationSeconds,
    double? DistanceMeters,
    double? ElevationGainMeters,
    double? AverageHeartRate,
    double? MaxHeartRate,
    double? Calories,
    double? StartLatitude,
    double? StartLongitude,
    bool HasTrack);

/// <summary>
/// Each user's Garmin activities. Every query runs in a transaction that sets
/// zonedose.user_id first, so the RLS policy shows only that user's rows.
/// </summary>
public sealed class GarminActivityStore : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly string _table;

    public GarminActivityStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _table = GarminActivityTable.Name(shellSettings);
    }

    /// <summary>The local start time of the user's latest activity, where an incremental sync resumes.</summary>
    public async Task<DateTime?> LatestLocalStartAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"SELECT max(coalesce(start_time_local, start_time AT TIME ZONE 'UTC')) FROM {_table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        var latest = await cmd.ExecuteScalarAsync(ct);
        await tx.CommitAsync(ct);
        return latest as DateTime?;
    }

    /// <summary>Inserts new activities and refreshes known ones (renamed on Garmin, say); returns how many were new.</summary>
    public async Task<int> UpsertAsync(string userId, IReadOnlyList<GarminActivity> activities, DateTimeOffset now, CancellationToken ct)
    {
        if (activities.Count == 0)
        {
            return 0;
        }
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        var added = 0;
        foreach (var a in activities)
        {
            // xmax = 0 only on a freshly inserted row: tells inserts from updates
            await using var cmd = new NpgsqlCommand($"""
                INSERT INTO {_table} (user_id, activity_id, name, type_key, start_time, start_time_local,
                    duration_s, distance_m, elevation_gain_m, average_hr, max_hr, calories,
                    start_lat, start_lon, summary, synced_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
                ON CONFLICT (user_id, activity_id) DO UPDATE SET
                    name = EXCLUDED.name, type_key = EXCLUDED.type_key, start_time = EXCLUDED.start_time,
                    start_time_local = EXCLUDED.start_time_local, duration_s = EXCLUDED.duration_s,
                    distance_m = EXCLUDED.distance_m, elevation_gain_m = EXCLUDED.elevation_gain_m,
                    average_hr = EXCLUDED.average_hr, max_hr = EXCLUDED.max_hr, calories = EXCLUDED.calories,
                    start_lat = EXCLUDED.start_lat, start_lon = EXCLUDED.start_lon,
                    summary = EXCLUDED.summary, synced_at = EXCLUDED.synced_at
                RETURNING xmax = 0
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(a.Id);
            cmd.Parameters.AddWithValue((object?)a.Name ?? DBNull.Value);
            cmd.Parameters.AddWithValue((object?)a.TypeKey ?? DBNull.Value);
            cmd.Parameters.AddWithValue(a.StartTime);
            cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Timestamp, Value = (object?)a.StartTimeLocal ?? DBNull.Value });
            foreach (var number in new[] { a.DurationSeconds, a.DistanceMeters, a.ElevationGainMeters, a.AverageHeartRate,
                a.MaxHeartRate, a.Calories, a.StartLatitude, a.StartLongitude })
            {
                cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Double, Value = (object?)number ?? DBNull.Value });
            }
            cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Jsonb, Value = a.Summary.GetRawText() });
            cmd.Parameters.AddWithValue(now);
            if ((bool)(await cmd.ExecuteScalarAsync(ct))!)
            {
                added++;
            }
        }
        await tx.CommitAsync(ct);
        return added;
    }

    private const string Columns = """
        activity_id, name, type_key, start_time, duration_s, distance_m, elevation_gain_m,
        average_hr, max_hr, calories, start_lat, start_lon, track_status = 'stored'
        """;

    /// <summary>The user's activities, newest first, started before <paramref name="before"/> if given.</summary>
    public async Task<IReadOnlyList<StoredActivity>> ListAsync(string userId, DateTimeOffset? before, int limit, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT {Columns}
            FROM {_table}
            WHERE user_id = $1 AND ($2::timestamptz IS NULL OR start_time < $2)
            ORDER BY start_time DESC, activity_id DESC
            LIMIT $3
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.TimestampTz, Value = (object?)before ?? DBNull.Value });
        cmd.Parameters.AddWithValue(limit);
        var list = new List<StoredActivity>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct))
            {
                list.Add(Read(r));
            }
        }
        await tx.CommitAsync(ct);
        return list;
    }

    /// <summary>One of the user's activities with Garmin's whole summary; null if there is none with that id.</summary>
    public async Task<(StoredActivity Activity, JsonElement Summary)?> GetAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"SELECT {Columns}, summary FROM {_table} WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        (StoredActivity, JsonElement)? found = null;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (await r.ReadAsync(ct))
            {
                using var summary = JsonDocument.Parse(r.GetString(13));
                found = (Read(r), summary.RootElement.Clone());
            }
        }
        await tx.CommitAsync(ct);
        return found;
    }

    private static StoredActivity Read(NpgsqlDataReader r) => new(
        r.GetInt64(0), Text(r, 1), Text(r, 2), r.GetFieldValue<DateTimeOffset>(3),
        Number(r, 4), Number(r, 5), Number(r, 6), Number(r, 7), Number(r, 8), Number(r, 9), Number(r, 10), Number(r, 11),
        !r.IsDBNull(12) && r.GetBoolean(12));

    private static string? Text(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    private static double? Number(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDouble(i);

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
