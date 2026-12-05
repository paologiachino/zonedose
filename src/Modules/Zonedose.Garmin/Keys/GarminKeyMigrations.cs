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
}
