using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// Daily health metrics from Garmin: one row per user, day and source (the
/// daily summary, HRV, sleep, VO2 max), holding Garmin's answer for that day
/// as it came. The fields Zonedose shows are read from it (GarminDailyStore),
/// so a field used later needs no new download. Health data, so the same RLS
/// as the other module tables.
/// </summary>
public sealed class GarminDailyMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = GarminDailyTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id        text NOT NULL,
                calendar_date  date NOT NULL,
                source         text NOT NULL,
                data           jsonb NOT NULL,
                synced_at      timestamptz NOT NULL,
                PRIMARY KEY (user_id, calendar_date, source)
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_daily_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }

    /// <summary>
    /// The last day each source has been read up to, per user, whether Garmin
    /// had data for it or not: a source with nothing (a watch without HRV)
    /// would otherwise look never synced and be read for a whole year every
    /// hour. Not health data, but per user, so the same RLS.
    /// </summary>
    public async Task<int> UpdateFrom1Async()
    {
        var table = GarminDailyTable.ProgressName(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id    text NOT NULL,
                source     text NOT NULL,
                synced_to  date NOT NULL,
                PRIMARY KEY (user_id, source)
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_daily_progress_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 2;
    }
}
