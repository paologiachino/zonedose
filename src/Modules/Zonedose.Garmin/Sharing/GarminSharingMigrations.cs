using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Sharing;

/// <summary>
/// Each person's consent to share their activities (decision 0004): when it was
/// given (null: never, or withdrawn), to which version of the explanation, and
/// the visibility new activities get while it is active. Same RLS as the other
/// module tables: nobody reads another person's row.
/// </summary>
public sealed class GarminSharingMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = GarminSharingTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id             text PRIMARY KEY,
                consented_at        timestamptz,
                consent_version     text,
                default_visibility  text NOT NULL DEFAULT 'public'
                                    CHECK (default_visibility IN ('private', 'public')),
                updated_at          timestamptz NOT NULL
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_sharing_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }
}
