using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Activities;

/// <summary>
/// The activities synced from Garmin. Created by the migrate step (migrator
/// role); the app role only reads and writes rows. Health data, so the same
/// Row-Level Security as the key table: a transaction sees only the rows of the
/// user it set, and none when it set no one.
///
/// The key includes the user: two Zonedose users connected to the same Garmin
/// account each get their own copy, and never see the other's.
/// </summary>
public sealed class GarminActivityMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = GarminActivityTable.Name(shellSettings);
        var index = GarminActivityTable.Name(shellSettings).TrimEnd('"') + "_start\"";
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id            text NOT NULL,
                activity_id        bigint NOT NULL,
                name               text,
                type_key           text,
                start_time         timestamptz NOT NULL,
                start_time_local   timestamp,
                duration_s         double precision,
                distance_m         double precision,
                elevation_gain_m   double precision,
                average_hr         double precision,
                max_hr             double precision,
                calories           double precision,
                start_lat          double precision,
                start_lon          double precision,
                summary            jsonb NOT NULL,
                synced_at          timestamptz NOT NULL,
                PRIMARY KEY (user_id, activity_id)
            );
            CREATE INDEX {index} ON {table} (user_id, start_time DESC);
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_activity_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }
}
