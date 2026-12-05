using System.Text;
using Microsoft.AspNetCore.DataProtection;
using Npgsql;
using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Keys;

/// <summary>When a user's Garmin key was first saved and last replaced. Never the key itself.</summary>
public sealed record GarminKeyStatus(DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

/// <summary>
/// Each user's Garmin Connect Personal API key, one row per user.
///
/// The key is encrypted with ASP.NET data protection before it reaches the
/// database. Orchard keeps a separate key ring per tenant in App_Data, so a copy
/// of the table alone does not reveal the keys (and App_Data must be backed up
/// with the database, docs/operations.md). The key never leaves this class
/// except through <see cref="GetKeyAsync"/>, for the sync, and is never logged.
///
/// Every query runs in a transaction that sets zonedose.user_id first: the RLS
/// policy of the table then shows only that user's row.
/// </summary>
public sealed class GarminKeyStore : IAsyncDisposable
{
    /// <summary>Data protection purpose: changing it makes every stored key unreadable.</summary>
    public const string ProtectorPurpose = "Zonedose.Garmin.PersonalApiKey.v1";

    private readonly NpgsqlDataSource _dataSource;
    private readonly string _table;
    private readonly IDataProtector _protector;
    private readonly TimeProvider _time;

    public GarminKeyStore(ShellSettings shellSettings, IDataProtectionProvider dataProtection, TimeProvider time)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _table = GarminKeyTable.Name(shellSettings);
        _protector = dataProtection.CreateProtector(ProtectorPurpose);
        _time = time;
    }

    public async Task<GarminKeyStatus?> GetStatusAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"SELECT created_at, updated_at FROM {_table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        GarminKeyStatus? status = null;
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            if (await reader.ReadAsync(ct))
            {
                status = new GarminKeyStatus(reader.GetFieldValue<DateTimeOffset>(0), reader.GetFieldValue<DateTimeOffset>(1));
            }
        }
        await tx.CommitAsync(ct);
        return status;
    }

    /// <summary>Saves the key, replacing the previous one if any.</summary>
    public async Task<GarminKeyStatus> SetAsync(string userId, string apiKey, CancellationToken ct)
    {
        var encrypted = _protector.Protect(Encoding.UTF8.GetBytes(apiKey));
        var now = _time.GetUtcNow();
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            INSERT INTO {_table} (user_id, api_key, created_at, updated_at) VALUES ($1, $2, $3, $3)
            ON CONFLICT (user_id) DO UPDATE SET api_key = EXCLUDED.api_key, updated_at = EXCLUDED.updated_at
            RETURNING created_at, updated_at
            """, conn);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(encrypted);
        cmd.Parameters.AddWithValue(now);
        GarminKeyStatus status;
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            await reader.ReadAsync(ct);
            status = new GarminKeyStatus(reader.GetFieldValue<DateTimeOffset>(0), reader.GetFieldValue<DateTimeOffset>(1));
        }
        await tx.CommitAsync(ct);
        return status;
    }

    /// <summary>Deletes the key; false if there was none.</summary>
    public async Task<bool> DeleteAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"DELETE FROM {_table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        var deleted = await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return deleted > 0;
    }

    /// <summary>The decrypted key, for calling Garmin on the user's behalf; null if none is saved.</summary>
    public async Task<string?> GetKeyAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"SELECT api_key FROM {_table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        var encrypted = await cmd.ExecuteScalarAsync(ct) as byte[];
        await tx.CommitAsync(ct);
        return encrypted is null ? null : Encoding.UTF8.GetString(_protector.Unprotect(encrypted));
    }

    private static async Task SetUserAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        // set_config(..., true) is SET LOCAL: it ends with the transaction, so a
        // pooled connection never carries one user's id into another request
        await using var cmd = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn);
        cmd.Parameters.AddWithValue(userId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
