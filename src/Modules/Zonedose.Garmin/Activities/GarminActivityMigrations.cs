using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Segments;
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

    /// <summary>
    /// Segments (stretches of road, trail or ski track) and every pass of an
    /// activity on them. Here because the passes reference the activities and go
    /// with them. A pass holds only what a leaderboard could show one day: no
    /// heart rate (decision 0004). Same RLS as the rest.
    ///
    /// <c>complete</c> says whether every past activity has been compared with
    /// the segment. The <c>segments_*</c> columns say what each activity was last
    /// examined with (version of the rules, track, sport): when one of them is no
    /// longer the current one, the hourly task examines the activity again.
    /// </summary>
    public async Task<int> UpdateFrom4Async()
    {
        var activities = GarminActivityTable.Name(shellSettings);
        var segments = GarminSegmentTable.Name(shellSettings);
        var passes = GarminSegmentTable.Passes(shellSettings);
        var passesByActivity = GarminTrackTable.Quoted(shellSettings, "zonedose_garmin_segment_passes_activity");
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {segments} (
                user_id        text NOT NULL,
                segment_id     bigint GENERATED ALWAYS AS IDENTITY,
                sport          text NOT NULL CHECK (sport IN ('cycling', 'cross_country_skiing', 'hiking')),
                kind           text NOT NULL CHECK (kind IN ('climb', 'flat', 'custom')),
                name           text NOT NULL,
                status         text NOT NULL CHECK (status IN ('proposed', 'confirmed', 'dismissed')),
                line           geometry(LineString, 4326) NOT NULL,
                altitudes_m    double precision[] NOT NULL,
                distances_m    double precision[] NOT NULL,
                length_m       double precision NOT NULL,
                gain_m         double precision,
                loss_m         double precision,
                average_grade  double precision,
                complete       boolean NOT NULL DEFAULT false,
                created_at     timestamptz NOT NULL,
                PRIMARY KEY (user_id, segment_id)
            );
            ALTER TABLE {segments} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_segment_owner ON {segments}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));

            CREATE TABLE {passes} (
                user_id            text NOT NULL,
                segment_id         bigint NOT NULL,
                activity_id        bigint NOT NULL,
                number             integer NOT NULL,
                start_time         timestamptz NOT NULL,
                seconds            double precision NOT NULL,
                moving_s           double precision NOT NULL,
                distance_m         double precision NOT NULL,
                average_speed_mps  double precision NOT NULL,
                average_power_w    double precision,
                PRIMARY KEY (user_id, segment_id, activity_id, number),
                FOREIGN KEY (user_id, segment_id) REFERENCES {segments} (user_id, segment_id) ON DELETE CASCADE,
                FOREIGN KEY (user_id, activity_id) REFERENCES {activities} (user_id, activity_id) ON DELETE CASCADE
            );
            CREATE INDEX {passesByActivity} ON {passes} (user_id, activity_id);
            ALTER TABLE {passes} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_segment_pass_owner ON {passes}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));

            ALTER TABLE {activities}
                ADD COLUMN segments_rules    integer,
                ADD COLUMN segments_track_at timestamptz,
                ADD COLUMN segments_type     text;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 5;
    }

    /// <summary>
    /// Proposals: <c>proposal_rules</c> is the version of the thresholds a segment
    /// was proposed with (null: made by hand), <c>proposals_seen</c> what each
    /// activity was last looked at with to find proposals (thresholds, track,
    /// type). When that is no longer the current one, the hourly task looks again.
    /// </summary>
    public async Task<int> UpdateFrom5Async()
    {
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            ALTER TABLE {GarminSegmentTable.Name(shellSettings)} ADD COLUMN proposal_rules integer;
            ALTER TABLE {GarminActivityTable.Name(shellSettings)} ADD COLUMN proposals_seen text;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 6;
    }

    /// <summary>
    /// What the activities without a track measured over time, for their charts:
    /// a table of its own, since everything that reads a track relies on its line.
    /// Same RLS as the tracks, and like them deleted with the activity.
    ///
    /// The files read before were found without a position and their measures
    /// dropped: they are marked to be fetched again. Those of indoor activities
    /// were never fetched.
    /// </summary>
    public async Task<int> UpdateFrom6Async()
    {
        var table = GarminTrackTable.Measures(shellSettings);
        var activities = GarminActivityTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id      text NOT NULL,
                activity_id  bigint NOT NULL,
                seconds      double precision[] NOT NULL,
                heart_rates  integer[] NOT NULL,
                distances_m  double precision[] NOT NULL,
                speeds_mps   double precision[] NOT NULL,
                powers_w     integer[] NOT NULL,
                cadences_rpm double precision[] NOT NULL,
                created_at   timestamptz NOT NULL,
                PRIMARY KEY (user_id, activity_id),
                FOREIGN KEY (user_id, activity_id) REFERENCES {activities} (user_id, activity_id) ON DELETE CASCADE
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_measures_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            UPDATE {activities} SET track_status = NULL WHERE track_status = 'none';
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 7;
    }

    /// <summary>
    /// The laps, a row each: same RLS as the tracks, and like them deleted with
    /// the activity. <c>start_s</c> counts from the same moment as the activity's
    /// track or measures, and is negative for a lap begun before the first position.
    ///
    /// Whether a file was read for laps is apart from <c>track_status</c>: to mark
    /// the tracks as to be fetched again would hide them in the meantime. Every
    /// activity already here starts as not read.
    /// </summary>
    public async Task<int> UpdateFrom7Async()
    {
        var table = GarminTrackTable.Laps(shellSettings);
        var activities = GarminActivityTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                user_id       text NOT NULL,
                activity_id   bigint NOT NULL,
                lap           integer NOT NULL,
                start_s       double precision NOT NULL,
                elapsed_s     double precision NOT NULL,
                timer_s       double precision,
                distance_m    double precision,
                average_hr    integer,
                max_hr        integer,
                average_w     integer,
                max_w         integer,
                cadence_rpm   double precision,
                ascent_m      integer,
                descent_m     integer,
                intensity     text,
                PRIMARY KEY (user_id, activity_id, lap),
                FOREIGN KEY (user_id, activity_id) REFERENCES {activities} (user_id, activity_id) ON DELETE CASCADE
            );
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY garmin_laps_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            ALTER TABLE {activities} ADD COLUMN laps_read boolean NOT NULL DEFAULT false;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 8;
    }

    /// <summary>
    /// How many laps from the start the person called warm-up; null while they did
    /// not choose, and then the laps the file calls warm-up count. On the activity
    /// and not on the laps, which are written again when the file changes.
    /// </summary>
    public async Task<int> UpdateFrom8Async()
    {
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            ALTER TABLE {GarminActivityTable.Name(shellSettings)} ADD COLUMN warmup_laps integer CHECK (warmup_laps >= 0);
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 9;
    }
}
