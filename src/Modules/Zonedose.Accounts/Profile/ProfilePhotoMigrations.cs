using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Accounts.Profile;

/// <summary>
/// The profile photo table. Created by the migrate step (migrator role, which
/// owns it); the application role only reads and writes rows (decision 0002).
///
/// Personal data, so Row-Level Security: a query of the app role sees only the
/// row of the user set with <c>set_config('zonedose.user_id', ..., true)</c> in
/// its transaction, and no row when none is set.
/// </summary>
public sealed class ProfilePhotoMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = ProfilePhotoTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id    text PRIMARY KEY,
                image      bytea NOT NULL,
                version    text NOT NULL,
                updated_at timestamptz NOT NULL
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY profile_photo_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }
}
