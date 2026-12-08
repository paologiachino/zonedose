using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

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

    /// <summary>
    /// GPS tracks, one per activity, in PostGIS (enabled when the database is
    /// created: the extension needs a superuser). Here rather than in a class of
    /// their own so they are created after the activities they reference: Orchard
    /// orders the versions of one migration class, not different classes.
    ///
    /// The track is a <c>LineStringM</c> in WGS 84 (SRID 4326): longitude and
    /// latitude, with M the seconds since <c>started_at</c>, so pace can be
    /// computed from the geometry alone. Altitude and heart rate, which can be
    /// missing at any point, go in arrays aligned with the points. A GiST index
    /// makes "activities near here" cheap later on. Same RLS as the activities;
    /// deleting an activity deletes its track.
    /// </summary>
    public async Task<int> UpdateFrom1Async()
    {
        var table = GarminTrackTable.Name(shellSettings);
        var activities = GarminActivityTable.Name(shellSettings);
        var index = GarminTrackTable.Quoted(shellSettings, "zonedose_garmin_tracks_geom");
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id      text NOT NULL,
                activity_id  bigint NOT NULL,
                started_at   timestamptz NOT NULL,
                track        geometry(LineStringM, 4326) NOT NULL,
                altitudes_m  double precision[] NOT NULL,
                heart_rates  integer[] NOT NULL,
                created_at   timestamptz NOT NULL,
                PRIMARY KEY (user_id, activity_id),
                FOREIGN KEY (user_id, activity_id) REFERENCES {activities} (user_id, activity_id) ON DELETE CASCADE
            );
            CREATE INDEX {index} ON {table} USING gist (track);
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_track_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));

            -- Where each activity's track stands: NULL not fetched yet, 'stored',
            -- 'none' (no GPS points or no file), 'unreadable' (not retried)
            ALTER TABLE {activities} ADD COLUMN track_status text;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 2;
    }

    /// <summary>
    /// Distance, speed, power and cadence at each track point, in arrays aligned
    /// with the points like altitude and heart rate. Nullable, since tracks
    /// stored before have none: those are marked to be fetched again, so the
    /// background sync replaces them (a few dozen per user per hour) with the
    /// new figures; a track stays readable until it is replaced. The migrator
    /// owns the table, so RLS does not hide rows from this update.
    /// </summary>
    public async Task<int> UpdateFrom2Async()
    {
        var table = GarminTrackTable.Name(shellSettings);
        var activities = GarminActivityTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            ALTER TABLE {table}
                ADD COLUMN distances_m  double precision[],
                ADD COLUMN speeds_mps   double precision[],
                ADD COLUMN powers_w     integer[],
                ADD COLUMN cadences_rpm double precision[];
            UPDATE {activities} SET track_status = NULL WHERE track_status = 'stored';
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 3;
    }

    /// <summary>
    /// Who may see each activity (decision 0004): private until its owner
    /// consents to share, so every existing activity starts private.
    /// <c>visibility_chosen_at</c> is set when the owner picks the visibility of
    /// that one activity (null: it came from the default), so "publish all"
    /// leaves a ride hidden by hand alone. Later audiences widen the check.
    /// </summary>
    public async Task<int> UpdateFrom3Async()
    {
        var table = GarminActivityTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            ALTER TABLE {table}
                ADD COLUMN visibility text NOT NULL DEFAULT 'private'
                    CHECK (visibility IN ('private', 'public')),
                ADD COLUMN visibility_chosen_at timestamptz;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 4;
    }
}
