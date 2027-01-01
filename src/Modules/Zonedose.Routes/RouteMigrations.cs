using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;

namespace Zonedose.Routes;

/// <summary>
/// The table of planned routes. Created by the migrate step (migrator role, which
/// owns it); the application role only reads and writes rows (decision 0002).
///
/// Personal data (a route usually starts at home), so Row-Level Security: a query
/// of the app role sees only the rows of the user set with
/// <c>set_config('zonedose.user_id', ..., true)</c> in its transaction, and no
/// row when none is set.
/// </summary>
public sealed class RouteMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var table = RouteTable.Name(shellSettings);
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                route_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id     text NOT NULL,
                name        text NOT NULL,
                sport       text NOT NULL,
                line        geometry(LineString, 4326) NOT NULL,
                altitudes_m double precision[] NOT NULL,
                distances_m double precision[] NOT NULL,
                length_m    double precision NOT NULL,
                gain_m      double precision,
                loss_m      double precision,
                imported_at timestamptz NOT NULL
            );
            CREATE INDEX {RouteTable.ByUserIndex(shellSettings)} ON {table} (user_id, imported_at DESC);
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY route_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
        return 1;
    }

    /// <summary>The type of a route within its sport; null where the person did not say it, as in every route there was.</summary>
    public async Task<int> UpdateFrom1Async()
    {
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"ALTER TABLE {RouteTable.Name(shellSettings)} ADD COLUMN type text;", conn);
        await cmd.ExecuteNonQueryAsync();
        return 2;
    }

    /// <summary>The points a route was drawn with; null for an imported one. Under the same row security as the line.</summary>
    public async Task<int> UpdateFrom2Async()
    {
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand($"ALTER TABLE {RouteTable.Name(shellSettings)} ADD COLUMN drawing jsonb;", conn);
        await cmd.ExecuteNonQueryAsync();
        return 3;
    }
}
