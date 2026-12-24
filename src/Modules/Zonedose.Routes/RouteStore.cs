using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;
using Zonedose.Garmin;
using Zonedose.Garmin.Segments;

namespace Zonedose.Routes;

/// <summary>A planned route without its line; the type is null when not said, gain and loss without altitudes.</summary>
public sealed record StoredRoute(
    long Id, string Name, string Sport, string? Type, double LengthMeters, double? GainMeters, double? LossMeters, DateTimeOffset ImportedAt);

/// <summary>
/// Each person's planned routes. Every query runs in a transaction that sets
/// zonedose.user_id first: the RLS policy of the table then shows only that
/// person's rows.
/// </summary>
public sealed class RouteStore(ShellSettings shellSettings) : IAsyncDisposable
{
    private const string Summary = "route_id, name, sport, type, length_m, gain_m, loss_m, imported_at";

    private readonly NpgsqlDataSource _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
    private readonly AccountLock _account = new(shellSettings);
    private readonly string _table = RouteTable.Name(shellSettings);

    /// <summary>Stores a route and returns its id.</summary>
    /// <exception cref="AccountDeletedException">The account no longer exists.</exception>
    public Task<long> AddAsync(
        string userId, string name, string sport, string? type, SegmentLine line, double? gainMeters, double? lossMeters, DateTimeOffset now,
        CancellationToken ct) =>
        RunAsync(userId, $"""
            INSERT INTO {_table} (user_id, name, sport, line, altitudes_m, distances_m, length_m, gain_m, loss_m, imported_at, type)
            VALUES ($1, $2, $3,
                ST_SetSRID(ST_MakeLine(ARRAY(
                    SELECT ST_MakePoint(p.lon, p.lat) FROM unnest($4::float8[], $5::float8[]) WITH ORDINALITY AS p(lon, lat, i) ORDER BY p.i)), 4326),
                $6, $7, $8, $9, $10, $11, $12)
            RETURNING route_id
            """, async cmd =>
        {
            await _account.HoldAsync(cmd.Connection!, userId, ct);
            cmd.Parameters.AddWithValue(name);
            cmd.Parameters.AddWithValue(sport);
            cmd.Parameters.AddWithValue(line.Longitudes);
            cmd.Parameters.AddWithValue(line.Latitudes);
            cmd.Parameters.AddWithValue(line.AltitudesMeters);
            cmd.Parameters.AddWithValue(line.DistancesMeters);
            cmd.Parameters.AddWithValue(line.LengthMeters);
            Add(cmd, NpgsqlDbType.Double, gainMeters);
            Add(cmd, NpgsqlDbType.Double, lossMeters);
            cmd.Parameters.AddWithValue(now);
            Add(cmd, NpgsqlDbType.Text, type);
            return (long)(await cmd.ExecuteScalarAsync(ct))!;
        }, ct);

    /// <summary>The person's routes, the latest imported first.</summary>
    public Task<IReadOnlyList<StoredRoute>> ListAsync(string userId, CancellationToken ct) =>
        RunAsync<IReadOnlyList<StoredRoute>>(userId,
            $"SELECT {Summary} FROM {_table} WHERE user_id = $1 ORDER BY imported_at DESC, route_id DESC", async cmd =>
        {
            var routes = new List<StoredRoute>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                routes.Add(Read(reader));
            }
            return routes;
        }, ct);

    /// <summary>One of the person's routes with its line; null if there is none with that id.</summary>
    public Task<(StoredRoute Route, SegmentLine Line)?> GetAsync(string userId, long id, CancellationToken ct) =>
        RunAsync<(StoredRoute, SegmentLine)?>(userId, $"""
            SELECT {Summary},
                ARRAY(SELECT ST_X(d.geom) FROM ST_DumpPoints(line) d ORDER BY d.path),
                ARRAY(SELECT ST_Y(d.geom) FROM ST_DumpPoints(line) d ORDER BY d.path),
                altitudes_m, distances_m
            FROM {_table} WHERE user_id = $1 AND route_id = $2
            """, async cmd =>
        {
            cmd.Parameters.AddWithValue(id);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            return await reader.ReadAsync(ct)
                ? (Read(reader), new SegmentLine(
                    reader.GetFieldValue<double[]>(8), reader.GetFieldValue<double[]>(9),
                    reader.GetFieldValue<double?[]>(10), reader.GetFieldValue<double[]>(11)))
                : null;
        }, ct);

    /// <summary>
    /// Changes what is not null; false if there is no such route. An empty type takes it away,
    /// and so does another sport without a type of its own.
    /// </summary>
    public Task<bool> UpdateAsync(string userId, long id, string? name, string? sport, string? type, CancellationToken ct) =>
        RunAsync(userId, $"""
            UPDATE {_table} SET name = COALESCE($3, name), sport = COALESCE($4, sport),
                type = CASE WHEN $5 IS NOT NULL THEN NULLIF($5, '') WHEN $4 <> sport THEN NULL ELSE type END
            WHERE user_id = $1 AND route_id = $2
            """, async cmd =>
        {
            cmd.Parameters.AddWithValue(id);
            Add(cmd, NpgsqlDbType.Text, name);
            Add(cmd, NpgsqlDbType.Text, sport);
            Add(cmd, NpgsqlDbType.Text, type);
            return await cmd.ExecuteNonQueryAsync(ct) > 0;
        }, ct);

    /// <summary>Deletes a route; false if there was none.</summary>
    public Task<bool> RemoveAsync(string userId, long id, CancellationToken ct) =>
        RunAsync(userId, $"DELETE FROM {_table} WHERE user_id = $1 AND route_id = $2", async cmd =>
        {
            cmd.Parameters.AddWithValue(id);
            return await cmd.ExecuteNonQueryAsync(ct) > 0;
        }, ct);

    /// <summary>Deletes all the person's routes in the transaction already under way on <paramref name="conn"/>.</summary>
    public async Task DeleteAllAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"DELETE FROM {_table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static StoredRoute Read(NpgsqlDataReader r) => new(
        r.GetInt64(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? null : r.GetString(3), r.GetDouble(4),
        r.IsDBNull(5) ? null : r.GetDouble(5), r.IsDBNull(6) ? null : r.GetDouble(6), r.GetFieldValue<DateTimeOffset>(7));

    private static void Add(NpgsqlCommand cmd, NpgsqlDbType type, object? value) =>
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = type, Value = value ?? DBNull.Value });

    /// <summary>One statement as <paramref name="userId"/>, which is also its first parameter.</summary>
    private async Task<T> RunAsync<T>(string userId, string sql, Func<NpgsqlCommand, Task<T>> run, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(sql, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        var result = await run(cmd);
        await tx.CommitAsync(ct);
        return result;
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
