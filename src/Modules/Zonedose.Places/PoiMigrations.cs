using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Places;

/// <summary>
/// The table of the points of interest. Created by the migrate step (migrator role, which
/// owns it); the application role only reads and writes rows (decision 0002).
///
/// Personal data (a place can be one's home), so Row-Level Security: a query of the app
/// role sees only the rows of the user set with <c>set_config('zonedose.user_id', ..., true)</c>
/// in its transaction, and no row when none is set.
///
/// The shared ones are seen by the others through a function, which runs with the rights of
/// its owner and so past that policy: it returns the shared rows only, and not the note. A
/// wider policy would show the note too, since it filters rows and not columns; a view with
/// its owner's rights could also be written through.
/// </summary>
public sealed class PoiMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = PoiTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                poi_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id    text NOT NULL,
                name       text NOT NULL,
                kind       text NOT NULL,
                note       text,
                place      geometry(Point, 4326) NOT NULL,
                altitude_m double precision,
                osm_ref    text,
                shared     boolean NOT NULL DEFAULT false,
                created_at timestamptz NOT NULL,
                UNIQUE (user_id, osm_ref)
            );
            CREATE INDEX {PoiTable.ByPlaceIndex(shellSettings)} ON {table} USING gist (place);
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY poi_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            CREATE FUNCTION {PoiTable.SharedFunction(shellSettings)}()
                RETURNS TABLE (poi_id bigint, user_id text, name text, kind text,
                    longitude double precision, latitude double precision, altitude_m double precision)
                LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
                AS $function$
                    SELECT p.poi_id, p.user_id, p.name, p.kind, ST_X(p.place), ST_Y(p.place), p.altitude_m
                    FROM {table} p WHERE p.shared
                $function$;
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }

    /// <summary>The copy of the places of OpenStreetMap: nobody's data, so without a user and without row security.</summary>
    public async Task<int> UpdateFrom1Async()
    {
        var table = PoiTable.Places(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                osm_ref    text PRIMARY KEY,
                kind       text NOT NULL,
                name       text NOT NULL,
                place      geometry(Point, 4326) NOT NULL,
                altitude_m double precision,
                renewed_at timestamptz NOT NULL
            );
            CREATE INDEX {PoiTable.PlacesByPlaceIndex(shellSettings)} ON {table} USING gist (place);
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 2;
    }

    /// <summary>
    /// The person and the point together, for what other modules attach to a point: a foreign key on
    /// the pair refuses the point of another person. On the id alone it would not, since the check of
    /// a foreign key is not subject to row security.
    /// </summary>
    public async Task<int> UpdateFrom2Async()
    {
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"ALTER TABLE {PoiTable.Name(shellSettings)} ADD UNIQUE (user_id, poi_id)", conn);
        await cmd.ExecuteNonQueryAsync();
        return 3;
    }
}
