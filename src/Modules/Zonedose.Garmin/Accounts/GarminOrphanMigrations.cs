using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Accounts;

/// <summary>
/// Once, deletes the rows of accounts deleted before <see cref="GarminAccountCleanup"/>
/// existed. Only a migration can: it runs as the owner of the tables, which RLS
/// does not restrict, while the application sees one user's rows at a time.
/// </summary>
public sealed class GarminOrphanMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        var users = GarminTrackTable.Quoted(shellSettings, "UserIndex");
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        // Orchard may be changing its own tables in this same step: fail the release rather than wait for ever
        await using (var timeout = new NpgsqlCommand("SET lock_timeout = '30s'", conn))
        {
            await timeout.ExecuteNonQueryAsync();
        }
        // In a new tenant the tables may not exist yet, and there is nothing to delete
        if (!await IsTrueAsync(conn, $"SELECT to_regclass('{users}') IS NOT NULL"))
        {
            return 1;
        }
        // No user at all means something is wrong, not that everyone was deleted
        if (!await IsTrueAsync(conn, $"SELECT EXISTS (SELECT 1 FROM {users})"))
        {
            return 1;
        }
        await using var tx = await conn.BeginTransactionAsync();
        foreach (var table in GarminAccountTables.All(shellSettings))
        {
            if (!await IsTrueAsync(conn, $"SELECT to_regclass('{table}') IS NOT NULL"))
            {
                continue;
            }
            await using var cmd = new NpgsqlCommand(
                $"DELETE FROM {table} t WHERE NOT EXISTS (SELECT 1 FROM {users} u WHERE u.\"UserId\" = t.user_id)", conn);
            await cmd.ExecuteNonQueryAsync();
        }
        await tx.CommitAsync();
        return 1;
    }

    private static async Task<bool> IsTrueAsync(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        return (bool)(await cmd.ExecuteScalarAsync())!;
    }
}
