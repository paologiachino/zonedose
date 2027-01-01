using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Keys;

/// <summary>
/// The Garmin key table. Created by the migrate step (migrator role, which owns
/// it); the application role only reads and writes rows (decision 0002).
///
/// Personal data, so Row-Level Security: the app role is not the owner, so the
/// policy applies to it and a query sees only the row of the user set with
/// <c>set_config('zonedose.user_id', ..., true)</c> in its transaction, and no
/// row when none is set. It is a second barrier after the WHERE clause.
/// </summary>
public sealed class GarminKeyMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = GarminKeyTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id    text PRIMARY KEY,
                api_key    bytea NOT NULL,
                created_at timestamptz NOT NULL,
                updated_at timestamptz NOT NULL
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_key_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }

    /// <summary>The outcome of the last sync, shown to the user next to the key.</summary>
    public async Task<int> UpdateFrom1Async()
    {
        var table = GarminKeyTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            ALTER TABLE {table}
                ADD COLUMN last_sync_at timestamptz,
                ADD COLUMN last_sync_error text;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 2;
    }

    /// <summary>
    /// Whether Garmin refused the key at the last sync: the scheduled sync then
    /// leaves the user alone until they save a new key, instead of knocking at
    /// Garmin every hour with an expired one.
    /// </summary>
    public async Task<int> UpdateFrom2Async()
    {
        var table = GarminKeyTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand(
            $"ALTER TABLE {table} ADD COLUMN key_rejected boolean NOT NULL DEFAULT false", conn);
        await cmd.ExecuteNonQueryAsync();
        return 3;
    }
}
