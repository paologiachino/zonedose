using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Sharing;
using Zonedose.Garmin.Tracks;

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
    bool HasTrack,
    string Visibility);

/// <summary>
/// What a list is narrowed to; null means no condition. <c>Types</c> are Garmin
/// type keys ("" for activities without one; an empty array matches nothing); <c>Search</c> is
/// a piece of the name, case ignored; the dates are local start dates, inclusive.
/// </summary>
public sealed record ActivityFilter(string[]? Types = null, string? Search = null, DateOnly? From = null, DateOnly? To = null);

/// <summary>An activity suggested for a comparison, and whether it followed the same route.</summary>
public sealed record SimilarActivity(StoredActivity Activity, bool SameRoute);

/// <summary>
/// Each user's Garmin activities. Every query runs in a transaction that sets
/// zonedose.user_id first, so the RLS policy shows only that user's rows.
/// </summary>
public sealed class GarminActivityStore : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly AccountLock _account;
    private readonly string _table;
    private readonly string _tracks;
    private readonly string _sharing;

    /// <summary>Two tracks follow the same route when their starts and their ends are this close...</summary>
    public const double SameRouteEndsMeters = 200;

    /// <summary>...and no point of either is farther than this from the other (Hausdorff distance).</summary>
    public const double SameRouteHausdorffMeters = 150;

    public GarminActivityStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _account = new AccountLock(shellSettings);
        _table = GarminActivityTable.Name(shellSettings);
        _tracks = GarminTrackTable.Name(shellSettings);
        _sharing = GarminSharingTable.Name(shellSettings);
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

    /// <summary>
    /// Inserts new activities and refreshes known ones whose summary changed on
    /// Garmin (renamed, another sport, trimmed); returns how many were new and
    /// how many changed. An unchanged row is left alone. When the start, duration
    /// or distance changed, the recording itself was edited, so the track is
    /// marked to be fetched again (the old one is served until then).
    /// A new activity gets the user's default visibility while their consent is
    /// active, private otherwise; an update never touches the visibility.
    /// </summary>
    public async Task<(int Added, int Updated)> UpsertAsync(string userId, IReadOnlyList<GarminActivity> activities, DateTimeOffset now, CancellationToken ct)
    {
        if (activities.Count == 0)
        {
            return (0, 0);
        }
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
        int added = 0, updated = 0;
        foreach (var a in activities)
        {
            // xmax = 0 only on a freshly inserted row: tells inserts from updates;
            // no row at all comes back when the WHERE skipped an unchanged one
            await using var cmd = new NpgsqlCommand($"""
                INSERT INTO {_table} (user_id, activity_id, name, type_key, start_time, start_time_local,
                    duration_s, distance_m, elevation_gain_m, average_hr, max_hr, calories,
                    start_lat, start_lon, summary, synced_at, visibility)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
                    coalesce((SELECT default_visibility FROM {_sharing}
                              WHERE user_id = $1 AND consented_at IS NOT NULL AND consent_version = $17), 'private'))
                ON CONFLICT (user_id, activity_id) DO UPDATE SET
                    name = EXCLUDED.name, type_key = EXCLUDED.type_key, start_time = EXCLUDED.start_time,
                    start_time_local = EXCLUDED.start_time_local, duration_s = EXCLUDED.duration_s,
                    distance_m = EXCLUDED.distance_m, elevation_gain_m = EXCLUDED.elevation_gain_m,
                    average_hr = EXCLUDED.average_hr, max_hr = EXCLUDED.max_hr, calories = EXCLUDED.calories,
                    start_lat = EXCLUDED.start_lat, start_lon = EXCLUDED.start_lon,
                    summary = EXCLUDED.summary, synced_at = EXCLUDED.synced_at,
                    track_status = CASE
                        WHEN {_table}.start_time IS DISTINCT FROM EXCLUDED.start_time
                          OR {_table}.duration_s IS DISTINCT FROM EXCLUDED.duration_s
                          OR {_table}.distance_m IS DISTINCT FROM EXCLUDED.distance_m
                        THEN NULL ELSE {_table}.track_status END
                WHERE {_table}.summary IS DISTINCT FROM EXCLUDED.summary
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
            cmd.Parameters.AddWithValue(GarminVisibility.ConsentVersion);
            switch (await cmd.ExecuteScalarAsync(ct))
            {
                case true:
                    added++;
                    break;
                case false:
                    updated++;
                    break;
            }
        }
        await tx.CommitAsync(ct);
        return (added, updated);
    }

    /// <summary>
    /// Deletes the user's activities that are not in <paramref name="onGarmin"/>,
    /// the complete list Garmin just gave: they were deleted there. Their tracks
    /// go with them (ON DELETE CASCADE). Returns how many were deleted.
    /// </summary>
    public async Task<int> DeleteMissingAsync(string userId, IReadOnlyCollection<long> onGarmin, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"DELETE FROM {_table} WHERE user_id = $1 AND NOT (activity_id = ANY($2))", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(onGarmin.ToArray());
        var deleted = await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return deleted;
    }

    private const string Columns = """
        activity_id, name, type_key, start_time, duration_s, distance_m, elevation_gain_m,
        average_hr, max_hr, calories, start_lat, start_lon, track_status = 'stored', visibility
        """;

    /// <summary>The user's activities, newest first, started before <paramref name="before"/> if given.</summary>
    public async Task<IReadOnlyList<StoredActivity>> ListAsync(
        string userId, DateTimeOffset? before, int limit, CancellationToken ct, ActivityFilter? filter = null)
    {
        filter ??= new ActivityFilter();
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT {Columns}
            FROM {_table}
            WHERE user_id = $1 AND ($2::timestamptz IS NULL OR start_time < $2)
              AND ($4::text[] IS NULL OR coalesce(type_key, '') = ANY($4))
              AND ($5::text IS NULL OR name ILIKE '%' || $5 || '%')
              AND ($6::date IS NULL OR {LocalDate} >= $6)
              AND ($7::date IS NULL OR {LocalDate} <= $7)
            ORDER BY start_time DESC, activity_id DESC
            LIMIT $3
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.TimestampTz, Value = (object?)before ?? DBNull.Value });
        cmd.Parameters.AddWithValue(limit);
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text, Value = (object?)filter.Types ?? DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Text, Value = filter.Search is { } q ? EscapeLike(q) : DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Date, Value = (object?)filter.From ?? DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Date, Value = (object?)filter.To ?? DBNull.Value });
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
                using var summary = JsonDocument.Parse(r.GetString(14));
                found = (Read(r), summary.RootElement.Clone());
            }
        }
        await tx.CommitAsync(ct);
        return found;
    }

    /// <summary>
    /// The user's other activities of the given Garmin types, to compare one with:
    /// those on the same route first, then the closest in distance, then the newest.
    /// Empty when the reference is not the user's.
    /// </summary>
    /// <remarks>
    /// The reference's own measures are computed once. Each candidate's track is found
    /// by primary key and compared in full only when its bounding box meets the
    /// reference's, grown by the end distance so that a straight road ridden on the
    /// other side still meets it (&amp;&amp; is a cheap box test here, not an index scan).
    /// Hausdorff distance has no geography version, so it is measured in Web Mercator
    /// and scaled by cos(latitude): metres, close enough to rank.
    /// </remarks>
    public async Task<IReadOnlyList<SimilarActivity>> SimilarAsync(
        string userId, long activityId, string[] types, int limit, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            WITH ref AS (
                SELECT r.distance_m AS ref_distance, t.track AS ref_track
                FROM {_table} r
                LEFT JOIN (SELECT activity_id, ST_Force2D(track) AS track FROM {_tracks} WHERE user_id = $1) t
                    ON t.activity_id = r.activity_id
                WHERE r.user_id = $1 AND r.activity_id = $2
            ), shape AS (
                -- The reference's measures, computed once: ends, simplified line, metres per
                -- Web Mercator unit, and its box grown by the end distance (in degrees)
                SELECT ref_distance, ref_track,
                       ST_StartPoint(ref_track)::geography AS ref_start,
                       ST_EndPoint(ref_track)::geography AS ref_end,
                       ST_Simplify(ST_Transform(ref_track, 3857), 10) AS ref_line,
                       cos(radians(ST_Y(ST_StartPoint(ref_track)))) AS scale,
                       ST_Expand(ref_track,
                           $5 / (111320 * cos(radians(ST_Y(ST_StartPoint(ref_track))))),
                           $5 / 111320) AS ref_box
                FROM ref
            )
            SELECT {Columns}, coalesce((
                SELECT ST_DWithin(ref_start, ST_StartPoint(ST_Force2D(t.track))::geography, $5)
                   AND ST_DWithin(ref_end, ST_EndPoint(ST_Force2D(t.track))::geography, $5)
                   AND ST_HausdorffDistance(ref_line, ST_Simplify(ST_Transform(ST_Force2D(t.track), 3857), 10)) * scale < $6
                FROM {_tracks} t
                WHERE t.user_id = $1 AND t.activity_id = a.activity_id AND t.track && ref_box
            ), false) AS same_route
            FROM {_table} a, shape
            WHERE a.user_id = $1 AND a.activity_id <> $2 AND coalesce(a.type_key, '') = ANY($3)
            ORDER BY same_route DESC,
                     CASE WHEN ref_distance > 0 THEN abs(a.distance_m - ref_distance) / ref_distance END ASC NULLS LAST,
                     a.start_time DESC, a.activity_id DESC
            LIMIT $4
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text, Value = types });
        cmd.Parameters.AddWithValue(limit);
        cmd.Parameters.AddWithValue(SameRouteEndsMeters);
        cmd.Parameters.AddWithValue(SameRouteHausdorffMeters);
        var list = new List<SimilarActivity>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct))
            {
                list.Add(new SimilarActivity(Read(r), r.GetBoolean(14)));
            }
        }
        await tx.CommitAsync(ct);
        return list;
    }

    /// <summary>How many activities the user has of each Garmin type (null: Garmin gave none).</summary>
    public async Task<IReadOnlyList<(string? TypeKey, int Count)>> TypeCountsAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"SELECT type_key, count(*)::int FROM {_table} WHERE user_id = $1 GROUP BY type_key ORDER BY count(*) DESC, type_key", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        var counts = new List<(string?, int)>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct))
            {
                counts.Add((Text(r, 0), r.GetInt32(1)));
            }
        }
        await tx.CommitAsync(ct);
        return counts;
    }

    /// <summary>The day the activity started where it took place (UTC if Garmin gave no local time).</summary>
    private const string LocalDate = "coalesce(start_time_local, start_time AT TIME ZONE 'UTC')::date";

    /// <summary>
    /// Sets the visibility the owner chose for one activity, and when; false if
    /// the user has no activity with that id.
    /// </summary>
    public async Task<bool> SetVisibilityAsync(string userId, long activityId, string visibility, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"UPDATE {_table} SET visibility = $3, visibility_chosen_at = $4 WHERE user_id = $1 AND activity_id = $2", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        cmd.Parameters.AddWithValue(visibility);
        cmd.Parameters.AddWithValue(now);
        var changed = await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return changed == 1;
    }

    /// <summary>
    /// Makes public every activity of the user whose visibility came from the
    /// default, leaving alone those the user chose by hand; returns how many
    /// changed. The caller checks the consent first.
    /// </summary>
    public async Task<int> PublishUnchosenAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            UPDATE {_table} SET visibility = 'public'
            WHERE user_id = $1 AND visibility = 'private' AND visibility_chosen_at IS NULL
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        var changed = await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return changed;
    }

    /// <summary>
    /// Whether other people may see an activity (decision 0004), over an activity
    /// <c>a</c> LEFT JOINed to its owner's sharing row <c>s</c> on user_id: public,
    /// and a consent given to the current version, which the query passes as
    /// <paramref name="versionParameter"/> (<see cref="GarminVisibility.ConsentVersion"/>).
    /// The one place the rule is written: the cross-user reads of later steps reuse it.
    /// </summary>
    private static string EffectivelyPublic(string versionParameter) =>
        $"a.visibility = 'public' AND s.consented_at IS NOT NULL AND s.consent_version = {versionParameter}";

    /// <summary>
    /// Whether the user's activity is visible to other people now. Read with the
    /// owner's own RLS transaction: no other user's row is involved.
    /// </summary>
    public async Task<bool> SharedWithOthersAsync(string userId, long activityId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT coalesce(bool_or({EffectivelyPublic("$3")}), false)
            FROM {_table} a LEFT JOIN {_sharing} s ON s.user_id = a.user_id
            WHERE a.user_id = $1 AND a.activity_id = $2
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        cmd.Parameters.AddWithValue(GarminVisibility.ConsentVersion);
        var shared = (bool)(await cmd.ExecuteScalarAsync(ct))!;
        await tx.CommitAsync(ct);
        return shared;
    }

    /// <summary>The search text matched literally: % and _ are not wildcards (ILIKE's escape is a backslash).</summary>
    private static string EscapeLike(string text) =>
        text.Replace(@"\", @"\\", StringComparison.Ordinal).Replace("%", @"\%", StringComparison.Ordinal).Replace("_", @"\_", StringComparison.Ordinal);

    private static StoredActivity Read(NpgsqlDataReader r) => new(
        r.GetInt64(0), Text(r, 1), Text(r, 2), r.GetFieldValue<DateTimeOffset>(3),
        Number(r, 4), Number(r, 5), Number(r, 6), Number(r, 7), Number(r, 8), Number(r, 9), Number(r, 10), Number(r, 11),
        !r.IsDBNull(12) && r.GetBoolean(12), r.GetString(13));

    private static string? Text(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    private static double? Number(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDouble(i);

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
