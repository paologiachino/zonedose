using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Users;
using YesSql;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Accounts;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Daily;
using Zonedose.Garmin.Keys;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Sharing;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>Deleting an account deletes the person's Garmin data, all of it, and nothing writes it back.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminAccountCleanupTests(OrchardFixture orchard) : IDisposable
{
    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    /// <summary>The fake Garmin is shared by every test.</summary>
    public void Dispose() => orchard.Garmin.BeforeAnswer = null;

    [Fact]
    public async Task Deleting_the_account_deletes_every_row_of_that_person_only()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var deleted = await PersonWithEverythingAsync();
        var other = await PersonWithEverythingAsync();
        var othersRows = await RowsAsync(other);

        await DeleteAccountAsync(deleted);

        Assert.All(await RowsAsync(deleted), table => Assert.Equal(0, table.Value));
        Assert.Equal(othersRows, await RowsAsync(other));
    }

    [Fact]
    public async Task Disabling_the_account_keeps_the_data()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var id = await PersonWithEverythingAsync();
        var before = await RowsAsync(id);

        await InTenantAsync(async s =>
        {
            var users = s.GetRequiredService<UserManager<IUser>>();
            var user = (OrchardCore.Users.Models.User)(await users.FindByIdAsync(id))!;
            await s.GetRequiredService<UserAdministration>().DisableAsync(user, id);
        });

        Assert.Equal(before, await RowsAsync(id));
    }

    /// <summary>The account disappears while Garmin is answering: whatever the sync had still to store is dropped.</summary>
    [Theory]
    [InlineData("/activitylist-service/")]
    [InlineData("/usersummary-service/")]
    [InlineData("/download-service/")]
    public async Task A_sync_under_way_writes_nothing_back(string deletedDuring)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (client, id) = await orchard.ActiveUserAsync();
        await ConnectAsync(client, Ride());
        var deleted = false;
        orchard.Garmin.BeforeAnswer = async path =>
        {
            if (!deleted && path.StartsWith(deletedDuring, StringComparison.Ordinal))
            {
                deleted = true;
                await DeleteAccountAsync(id);
            }
        };

        GarminSyncResult? result = null;
        await InTenantAsync(async s => result = await s.GetRequiredService<GarminSync>().SyncAsync(id, 10, full: true, Token));

        Assert.True(deleted);
        Assert.Null(result);
        Assert.All(await RowsAsync(id), table => Assert.Equal(0, table.Value));
    }

    [Fact]
    public async Task Nothing_can_be_stored_for_a_deleted_account()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (_, id) = await orchard.ActiveUserAsync();
        await DeleteAccountAsync(id);
        var now = DateTimeOffset.UtcNow;
        var line = new SegmentLine([7.68, 7.69], [45.07, 45.08], [240, 250], [0, 1300]);
        using var json = JsonDocument.Parse("{}");
        var activity = new GarminActivity(1, "Synthetic ride", "road_biking", now, null, null, null, null, null, null, null, null, null, json.RootElement);

        await InTenantAsync(async s =>
        {
            Func<Task>[] writes =
            [
                () => s.GetRequiredService<GarminKeyStore>().SetAsync(id, "synthetic-key", Token),
                () => s.GetRequiredService<GarminSharingStore>().SetAsync(id, true, GarminVisibility.Public, now, Token),
                () => s.GetRequiredService<GarminActivityStore>().UpsertAsync(id, [activity], now, Token),
                () => s.GetRequiredService<GarminTrackStore>().SaveAsync(id, 1, new FitRecording([], []), now, Token),
                () => s.GetRequiredService<GarminDailyStore>().UpsertAsync(id, "summary", [(new DateOnly(2026, 10, 5), json.RootElement)], now, Token),
                () => s.GetRequiredService<GarminDailyStore>().MarkSyncedAsync(id, "summary", new DateOnly(2026, 10, 5), Token),
                () => s.GetRequiredService<GarminSegmentStore>().AddAsync(id,
                    new NewSegment("cycling", "custom", "Synthetic", "confirmed", line, null, null, null), now, Token),
            ];
            foreach (var write in writes)
            {
                await Assert.ThrowsAsync<AccountDeletedException>(write);
            }
        });

        Assert.All(await RowsAsync(id), table => Assert.Equal(0, table.Value));
    }

    /// <summary>Orchard commits at the end of the request: until then the user still looks alive to everyone else.</summary>
    [Fact]
    public async Task A_write_during_the_deletion_waits_for_its_outcome()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (_, id) = await orchard.ActiveUserAsync();
        Task write = Task.CompletedTask;

        await InTenantAsync(async s =>
        {
            await DeleteAsync(s, id);
            write = s.GetRequiredService<GarminKeyStore>().SetAsync(id, "synthetic-key", Token);
            await Task.WhenAny(write, Task.Delay(TimeSpan.FromSeconds(1), Token));
            Assert.False(write.IsCompleted);
        });

        await Assert.ThrowsAsync<AccountDeletedException>(() => write);
        Assert.All(await RowsAsync(id), table => Assert.Equal(0, table.Value));
    }

    /// <summary>A sign-in updates the user, and Orchard rewrites its index row: that must not look like a deletion.</summary>
    [Fact]
    public async Task A_write_during_an_update_of_the_user_goes_through()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (_, id) = await orchard.ActiveUserAsync();

        await InTenantAsync(async s =>
        {
            var users = s.GetRequiredService<UserManager<IUser>>();
            var user = (OrchardCore.Users.Models.User)(await users.FindByIdAsync(id))!;
            Account.SetDisplayName(user, "Synthetic Person");
            Assert.True((await users.UpdateAsync(user)).Succeeded);
            await s.GetRequiredService<ISession>().FlushAsync(Token);

            await s.GetRequiredService<GarminKeyStore>().SetAsync(id, "synthetic-key", Token).WaitAsync(TimeSpan.FromSeconds(10), Token);
        });

        Assert.Equal(1, (await RowsAsync(id))["keys"]);
    }

    [Fact]
    public async Task If_the_data_cannot_be_deleted_the_account_stays_too()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var id = await PersonWithEverythingAsync();
        var before = await RowsAsync(id);
        var sharing = $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_sharing\"";
        var function = $"\"{orchard.ZonedoseTablePrefix}_refuse\"";
        await AsMigratorAsync($"""
            CREATE FUNCTION {function}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$;
            CREATE TRIGGER refuse BEFORE DELETE ON {sharing} FOR EACH ROW EXECUTE FUNCTION {function}();
            """);
        try
        {
            await InTenantAsync(s => DeleteAsync(s, id));
        }
        finally
        {
            await AsMigratorAsync($"DROP FUNCTION {function}() CASCADE");
        }

        await InTenantAsync(async s => Assert.NotNull(await s.GetRequiredService<UserManager<IUser>>().FindByIdAsync(id)));
        Assert.Equal(before, await RowsAsync(id));
    }

    [Fact]
    public async Task The_migration_deletes_what_earlier_deletions_left()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var kept = await PersonWithEverythingAsync();
        var before = await RowsAsync(kept);
        var gone = "gone-" + Guid.NewGuid().ToString("N");
        await CopyRowsAsync(kept, gone);
        Assert.Equal(before, await RowsAsync(gone));

        Assert.Equal(1, await new GarminOrphanMigrations(Settings(orchard.ZonedoseTablePrefix)).CreateAsync());

        Assert.All(await RowsAsync(gone), table => Assert.Equal(0, table.Value));
        Assert.Equal(before, await RowsAsync(kept));
    }

    /// <summary>No user at all means something is wrong, not that everyone was deleted.</summary>
    [Fact]
    public async Task The_migration_does_nothing_without_users()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        // A tenant of its own, dropped with the others: its name starts with this run's
        var prefix = orchard.ZonedoseTablePrefix + "_empty";
        var keys = $"\"{prefix}_zonedose_garmin_keys\"";
        await AsMigratorAsync($"CREATE TABLE {keys} (user_id text); INSERT INTO {keys} VALUES ('someone')");

        // Orchard's users not created yet, then created and empty
        await new GarminOrphanMigrations(Settings(prefix)).CreateAsync();
        Assert.Equal(1, await CountAsync(keys, "someone"));
        await AsMigratorAsync($"CREATE TABLE \"{prefix}_UserIndex\" (\"UserId\" text)");
        await new GarminOrphanMigrations(Settings(prefix)).CreateAsync();

        Assert.Equal(1, await CountAsync(keys, "someone"));
    }

    private static ShellSettings Settings(string prefix)
    {
        var settings = new ShellSettings { Name = "test" };
        settings["ConnectionString"] = OrchardFixture.MigratorConnection;
        settings["TablePrefix"] = prefix;
        return settings;
    }

    private static FakeActivity Ride(int daysAgo = 0) =>
        (FakeActivity.New(Day.AddDays(-daysAgo)) with { Type = "road_biking" }).WithTrack(60);

    private async Task<string> ConnectAsync(HttpClient client, params FakeActivity[] rides)
    {
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, rides);
        orchard.Garmin.AddDays(key, new FakeDay(DateOnly.FromDateTime(orchard.Clock.GetUtcNow().UtcDateTime).AddDays(-1)));
        return key;
    }

    /// <summary>A person with rows in every table of the module; a new table must be filled here too.</summary>
    private async Task<string> PersonWithEverythingAsync()
    {
        var (client, id) = await orchard.ActiveUserAsync();
        var ride = Ride();
        await ConnectAsync(client, ride, FakeActivity.New(Day.AddDays(1)).WithMeasures(5) with
        {
            Laps = [new FakeLap(new DateTimeOffset(Day.AddDays(1)), 10), new FakeLap(new DateTimeOffset(Day.AddDays(1).AddSeconds(10)), 10)],
        });
        Assert.Equal(HttpStatusCode.OK,
            (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/sharing", new { consent = true, default_visibility = "public" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        Assert.Equal(HttpStatusCode.Created,
            (await client.PostAsync("/api/garmin/segments", new { activity_id = ride.Id, from = 10, to = 40, name = "Synthetic stretch" })).StatusCode);
        Assert.All(await RowsAsync(id), table => Assert.True(table.Value > 0, $"no rows in {table.Key}"));
        return id;
    }

    private async Task InTenantAsync(Func<IServiceProvider, Task> work)
    {
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s => work(s.ServiceProvider));
    }

    private Task DeleteAccountAsync(string id) => InTenantAsync(s => DeleteAsync(s, id));

    private static async Task DeleteAsync(IServiceProvider services, string id)
    {
        var users = services.GetRequiredService<UserManager<IUser>>();
        Assert.True((await users.DeleteAsync((await users.FindByIdAsync(id))!)).Succeeded);
    }

    /// <summary>The module's tables, found in the database so a new one is never forgotten.</summary>
    private async Task<List<string>> TablesAsync()
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND starts_with(tablename, $1) ORDER BY 1", conn);
        cmd.Parameters.AddWithValue(orchard.ZonedoseTablePrefix + "_zonedose_garmin_");
        var tables = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(Token);
        while (await reader.ReadAsync(Token))
        {
            tables.Add(reader.GetString(0));
        }
        return tables;
    }

    /// <summary>The person's rows in each table ("keys", "activities"...), as the migrator: RLS hides nothing from the owner.</summary>
    private async Task<SortedDictionary<string, long>> RowsAsync(string userId)
    {
        var rows = new SortedDictionary<string, long>(StringComparer.Ordinal);
        foreach (var table in await TablesAsync())
        {
            rows[table[(orchard.ZonedoseTablePrefix + "_zonedose_garmin_").Length..]] = await CountAsync($"\"{table}\"", userId);
        }
        return rows;
    }

    private static async Task<long> CountAsync(string table, string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"SELECT count(*) FROM {table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        return (long)(await cmd.ExecuteScalarAsync(Token))!;
    }

    /// <summary>The same rows under another user id, as a deletion before the cleanup existed left them.</summary>
    private async Task CopyRowsAsync(string from, string to)
    {
        // The tables the others reference come first
        foreach (var table in (await TablesAsync()).OrderBy(t => t.EndsWith("_activities", StringComparison.Ordinal) || t.EndsWith("_segments", StringComparison.Ordinal) ? 0 : 1))
        {
            await AsMigratorAsync($"""
                CREATE TEMP TABLE copied AS SELECT * FROM "{table}" WHERE user_id = '{from}';
                UPDATE copied SET user_id = '{to}';
                INSERT INTO "{table}" OVERRIDING SYSTEM VALUE SELECT * FROM copied;
                DROP TABLE copied;
                """);
        }
    }

    private static async Task AsMigratorAsync(string sql)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync(Token);
    }
}
