using Npgsql;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;

namespace Zonedose.Accounts.Profile;

/// <summary>A stored photo: a JPEG made by <see cref="ProfilePhotoImage"/>, and the name of this version of it.</summary>
public sealed record ProfilePhoto(byte[] Image, string Version);

/// <summary>
/// Each person's profile photo, one row per person: a new photo replaces the old one.
///
/// Every query runs in a transaction that sets zonedose.user_id first: the RLS
/// policy of the table then shows only that person's row.
/// </summary>
public sealed class ProfilePhotoStore(ShellSettings shellSettings, TimeProvider time) : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
    private readonly AccountLock _account = new(shellSettings);
    private readonly string _table = ProfilePhotoTable.Name(shellSettings);

    public Task<ProfilePhoto?> GetAsync(string userId, CancellationToken ct) =>
        RunAsync(userId, $"SELECT image, version FROM {_table} WHERE user_id = $1", async cmd =>
        {
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            return await reader.ReadAsync(ct) ? new ProfilePhoto(reader.GetFieldValue<byte[]>(0), reader.GetString(1)) : null;
        }, ct);

    /// <summary>The version of the person's photo, without reading the photo; null if there is none.</summary>
    public Task<string?> GetVersionAsync(string userId, CancellationToken ct) =>
        RunAsync(userId, $"SELECT version FROM {_table} WHERE user_id = $1",
            async cmd => await cmd.ExecuteScalarAsync(ct) as string, ct);

    /// <summary>Saves the photo, replacing the previous one if any.</summary>
    /// <returns>The new version: random, so it changes even for the same image.</returns>
    /// <exception cref="AccountDeletedException">The account no longer exists.</exception>
    public Task<string> SetAsync(string userId, byte[] image, CancellationToken ct) =>
        RunAsync(userId, $"""
            INSERT INTO {_table} (user_id, image, version, updated_at) VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id) DO UPDATE
                SET image = EXCLUDED.image, version = EXCLUDED.version, updated_at = EXCLUDED.updated_at
            """, async cmd =>
        {
            await _account.HoldAsync(cmd.Connection!, userId, ct);
            var version = Guid.NewGuid().ToString("N");
            cmd.Parameters.AddWithValue(image);
            cmd.Parameters.AddWithValue(version);
            cmd.Parameters.AddWithValue(time.GetUtcNow());
            await cmd.ExecuteNonQueryAsync(ct);
            return version;
        }, ct);

    /// <summary>Deletes the photo; false if there was none.</summary>
    public Task<bool> DeleteAsync(string userId, CancellationToken ct) =>
        RunAsync(userId, DeleteSql, async cmd => await cmd.ExecuteNonQueryAsync(ct) > 0, ct);

    /// <summary>Deletes the photo in the transaction already under way on <paramref name="conn"/>.</summary>
    public async Task DeleteAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(DeleteSql, conn);
        cmd.Parameters.AddWithValue(userId);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private string DeleteSql => $"DELETE FROM {_table} WHERE user_id = $1";

    /// <summary>One statement as <paramref name="userId"/>, which is also its first parameter.</summary>
    private async Task<T> RunAsync<T>(string userId, string sql, Func<NpgsqlCommand, Task<T>> run, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(sql, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        var result = await run(cmd);
        await tx.CommitAsync(ct);
        return result;
    }

    /// <summary>
    /// The last argument makes it SET LOCAL: it ends with the transaction, so a
    /// pooled connection never carries one user's id into another request.
    /// </summary>
    private static async Task SetUserAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await using var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn);
        set.Parameters.AddWithValue(userId);
        await set.ExecuteNonQueryAsync(ct);
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
