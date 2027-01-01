using System.Text.Json.Serialization;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;
using Zonedose.Garmin;

namespace Zonedose.Places;

/// <summary>A person's point of interest, as its owner sees it. <c>OsmRef</c> is where it comes from in OpenStreetMap, null if not from there.</summary>
public sealed record Poi(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("note")] string? Note,
    [property: JsonPropertyName("lon")] double Longitude,
    [property: JsonPropertyName("lat")] double Latitude,
    [property: JsonPropertyName("altitude_m")] double? AltitudeMeters,
    [property: JsonPropertyName("osm_ref")] string? OsmRef,
    [property: JsonPropertyName("shared")] bool Shared);

/// <summary>A point of interest that <paramref name="UserId"/> shares: all that others may know of it.</summary>
public sealed record SharedPoi(long Id, string UserId, string Name, string Kind, double Longitude, double Latitude, double? AltitudeMeters);

/// <summary>The person has as many as one can.</summary>
public sealed class TooManyPoisException() : Exception($"At most {PoiStore.MaxForEachPerson} points of interest");

/// <summary>
/// Each person's points of interest. Every query runs in a transaction that sets
/// zonedose.user_id first: the RLS policy of the table then shows only that person's rows.
/// </summary>
public sealed class PoiStore(ShellSettings shellSettings) : IAsyncDisposable
{
    public const int MaxForEachPerson = 1000;

    private const string Columns = "poi_id, name, kind, note, ST_X(place), ST_Y(place), altitude_m, osm_ref, shared";

    private readonly NpgsqlDataSource _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
    private readonly AccountLock _account = new(shellSettings);
    private readonly string _table = PoiTable.Name(shellSettings);
    private readonly string _shared = PoiTable.SharedFunction(shellSettings);

    /// <summary>
    /// Saves a place, private. A place of OpenStreetMap the person already has is not saved
    /// again: that one comes back, with false.
    /// </summary>
    /// <exception cref="AccountDeletedException">The account no longer exists.</exception>
    /// <exception cref="TooManyPoisException">The person has no room for another.</exception>
    public Task<(Poi Poi, bool Added)> AddAsync(
        string userId, string name, string kind, string? note, double longitude, double latitude, double? altitudeMeters, string? osmRef,
        DateTimeOffset now, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await _account.HoldAsync(conn, userId, ct);
            if (await SavedAsync(conn, userId, osmRef, ct) is { } saved)
            {
                return (saved, false);
            }
            // Two requests at the same moment can pass it by one: the limit is only against runaway growth
            await using (var count = Command(conn, $"SELECT count(*) FROM {_table} WHERE user_id = $1", userId))
            {
                if ((long)(await count.ExecuteScalarAsync(ct))! >= MaxForEachPerson)
                {
                    throw new TooManyPoisException();
                }
            }
            await using var add = Command(conn, $"""
                INSERT INTO {_table} (user_id, name, kind, note, place, altitude_m, osm_ref, created_at)
                VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), $7, $8, $9)
                ON CONFLICT (user_id, osm_ref) DO NOTHING
                RETURNING {Columns}
                """, userId);
            add.Parameters.AddWithValue(name);
            add.Parameters.AddWithValue(kind);
            Add(add, NpgsqlDbType.Text, note);
            add.Parameters.AddWithValue(longitude);
            add.Parameters.AddWithValue(latitude);
            Add(add, NpgsqlDbType.Double, altitudeMeters);
            Add(add, NpgsqlDbType.Text, osmRef);
            add.Parameters.AddWithValue(now);
            return await ReadOneAsync(add, ct) is { } added
                ? (added, true)
                // Saved by another request since we looked
                : ((await SavedAsync(conn, userId, osmRef, ct))!, false);
        }, ct);

    /// <summary>The person's own, the latest saved first.</summary>
    public Task<IReadOnlyList<Poi>> ListAsync(string userId, CancellationToken ct) =>
        RunAsync<IReadOnlyList<Poi>>(userId, async conn =>
        {
            await using var cmd = Command(conn, $"SELECT {Columns} FROM {_table} WHERE user_id = $1 ORDER BY created_at DESC, poi_id DESC", userId);
            var pois = new List<Poi>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                pois.Add(Read(reader));
            }
            return pois;
        }, ct);

    /// <summary>Those that the others share, without their notes. Also of accounts that are no longer active.</summary>
    public Task<IReadOnlyList<SharedPoi>> SharedWithAsync(string userId, CancellationToken ct) =>
        RunAsync<IReadOnlyList<SharedPoi>>(userId, async conn =>
        {
            await using var cmd = Command(conn,
                $"SELECT poi_id, user_id, name, kind, longitude, latitude, altitude_m FROM {_shared}() WHERE user_id <> $1 ORDER BY poi_id", userId);
            var pois = new List<SharedPoi>();
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                pois.Add(new SharedPoi(reader.GetInt64(0), reader.GetString(1), reader.GetString(2), reader.GetString(3),
                    reader.GetDouble(4), reader.GetDouble(5), reader.IsDBNull(6) ? null : reader.GetDouble(6)));
            }
            return pois;
        }, ct);

    /// <summary>Changes one of the person's own; null if there is none with that id. Its place stays.</summary>
    public Task<Poi?> UpdateAsync(string userId, long id, string name, string kind, string? note, bool shared, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await using var cmd = Command(conn, $"""
                UPDATE {_table} SET name = $3, kind = $4, note = $5, shared = $6 WHERE user_id = $1 AND poi_id = $2 RETURNING {Columns}
                """, userId);
            cmd.Parameters.AddWithValue(id);
            cmd.Parameters.AddWithValue(name);
            cmd.Parameters.AddWithValue(kind);
            Add(cmd, NpgsqlDbType.Text, note);
            cmd.Parameters.AddWithValue(shared);
            return await ReadOneAsync(cmd, ct);
        }, ct);

    /// <summary>Deletes one of the person's own; false if there was none.</summary>
    public Task<bool> RemoveAsync(string userId, long id, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await using var cmd = Command(conn, $"DELETE FROM {_table} WHERE user_id = $1 AND poi_id = $2", userId);
            cmd.Parameters.AddWithValue(id);
            return await cmd.ExecuteNonQueryAsync(ct) > 0;
        }, ct);

    /// <summary>Deletes all the person's own in the transaction already under way on <paramref name="conn"/>.</summary>
    public async Task DeleteAllAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = Command(conn, $"DELETE FROM {_table} WHERE user_id = $1", userId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private async Task<Poi?> SavedAsync(NpgsqlConnection conn, string userId, string? osmRef, CancellationToken ct)
    {
        if (osmRef is null)
        {
            return null;
        }
        await using var cmd = Command(conn, $"SELECT {Columns} FROM {_table} WHERE user_id = $1 AND osm_ref = $2", userId);
        cmd.Parameters.AddWithValue(osmRef);
        return await ReadOneAsync(cmd, ct);
    }

    private static async Task<Poi?> ReadOneAsync(NpgsqlCommand cmd, CancellationToken ct)
    {
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? Read(reader) : null;
    }

    private static Poi Read(NpgsqlDataReader r) => new(
        r.GetInt64(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? null : r.GetString(3), r.GetDouble(4), r.GetDouble(5),
        r.IsDBNull(6) ? null : r.GetDouble(6), r.IsDBNull(7) ? null : r.GetString(7), r.GetBoolean(8));

    /// <summary>A statement whose first parameter is the person.</summary>
    private static NpgsqlCommand Command(NpgsqlConnection conn, string sql, string userId)
    {
        var cmd = new NpgsqlCommand(sql, conn);
        cmd.Parameters.AddWithValue(userId);
        return cmd;
    }

    private static void Add(NpgsqlCommand cmd, NpgsqlDbType type, object? value) =>
        cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = type, Value = value ?? DBNull.Value });

    /// <summary>One transaction as <paramref name="userId"/>.</summary>
    private async Task<T> RunAsync<T>(string userId, Func<NpgsqlConnection, Task<T>> run, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        var result = await run(conn);
        await tx.CommitAsync(ct);
        return result;
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
