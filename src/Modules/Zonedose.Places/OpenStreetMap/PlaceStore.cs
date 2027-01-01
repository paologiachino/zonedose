using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Serialization;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;

namespace Zonedose.Places.OpenStreetMap;

/// <summary>The copy as the API gives it: JSON, compressed, and when it was made.</summary>
public sealed record PackedPlaces(DateTimeOffset RenewedAt, byte[] Compressed);

/// <summary>
/// The copy of the places of OpenStreetMap: the same for everybody, nobody's data. Always
/// replaced whole.
/// </summary>
public sealed class PlaceStore(ShellSettings shellSettings) : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
    private readonly string _table = PoiTable.Places(shellSettings);

    /// <summary>The last one asked for: it changes once a month.</summary>
    private PackedPlaces? _packed;

    /// <summary>When the copy was made and how many places it has; null if there is none.</summary>
    public async Task<(DateTimeOffset RenewedAt, long Count)?> StateAsync(CancellationToken ct)
    {
        await using var cmd = _dataSource.CreateCommand($"SELECT max(renewed_at), count(*) FROM {_table}");
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        return reader.IsDBNull(0) ? null : (reader.GetFieldValue<DateTimeOffset>(0), reader.GetInt64(1));
    }

    /// <summary>Puts these in the place of all there were, in one transaction.</summary>
    public async Task ReplaceAsync(IReadOnlyList<OsmPlace> places, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await using (var delete = new NpgsqlCommand($"DELETE FROM {_table}", conn, tx))
        {
            await delete.ExecuteNonQueryAsync(ct);
        }
        await using var insert = new NpgsqlCommand($"""
            INSERT INTO {_table} (osm_ref, kind, name, place, altitude_m, renewed_at)
            SELECT p.osm_ref, p.kind, p.name, ST_SetSRID(ST_MakePoint(p.lon, p.lat), 4326), p.altitude_m, $7
            FROM unnest($1::text[], $2::text[], $3::text[], $4::float8[], $5::float8[], $6::float8[]) AS p(osm_ref, kind, name, lon, lat, altitude_m)
            """, conn, tx);
        insert.Parameters.AddWithValue(places.Select(p => p.Ref).ToArray());
        insert.Parameters.AddWithValue(places.Select(p => p.Kind).ToArray());
        insert.Parameters.AddWithValue(places.Select(p => p.Name).ToArray());
        insert.Parameters.AddWithValue(places.Select(p => p.Longitude).ToArray());
        insert.Parameters.AddWithValue(places.Select(p => p.Latitude).ToArray());
        insert.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Double, Value = places.Select(p => p.AltitudeMeters).ToArray() });
        insert.Parameters.AddWithValue(now);
        await insert.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>All the places, ready to be sent; null if there is no copy.</summary>
    public async Task<PackedPlaces?> PackedAsync(CancellationToken ct)
    {
        if (await StateAsync(ct) is not { } state)
        {
            return null;
        }
        if (_packed is { } packed && packed.RenewedAt == state.RenewedAt)
        {
            return packed;
        }
        await using var cmd = _dataSource.CreateCommand(
            $"SELECT osm_ref, kind, name, ST_X(place), ST_Y(place), altitude_m, renewed_at FROM {_table} ORDER BY osm_ref");
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        // Lists and not objects: the names of the fields, thousands of times, would be most of it
        var places = new List<object?[]>();
        DateTimeOffset? renewed = null;
        while (await reader.ReadAsync(ct))
        {
            // Five decimals are about one metre
            places.Add([reader.GetString(0), reader.GetString(1), reader.GetString(2),
                Math.Round(reader.GetDouble(3), 5), Math.Round(reader.GetDouble(4), 5), reader.IsDBNull(5) ? null : reader.GetDouble(5)]);
            renewed ??= reader.GetFieldValue<DateTimeOffset>(6);
        }
        if (renewed is null)
        {
            return null;
        }
        using var compressed = new MemoryStream();
        await using (var gzip = new GZipStream(compressed, CompressionLevel.SmallestSize, leaveOpen: true))
        {
            await JsonSerializer.SerializeAsync(gzip, new PlacesOut(places), JsonSerializerOptions.Web, ct);
        }
        return _packed = new PackedPlaces(renewed.Value, compressed.ToArray());
    }

    private sealed record PlacesOut([property: JsonPropertyName("places")] List<object?[]> Places);

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
