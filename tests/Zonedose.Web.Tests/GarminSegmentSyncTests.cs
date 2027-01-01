using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.BackgroundTasks;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>Passes kept up to date: by the sync for new tracks, by the hourly task for the rest.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSegmentSyncTests(OrchardFixture orchard)
{
    private sealed record PassOut(long Activity_id, double Seconds, int Rank);

    private sealed record SegmentOut(long Id, bool Complete, int Passes, PassOut[] Ranking);

    private const string Path = "/api/garmin/segments";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private IShellHost ShellHost => orchard.Factory.Services.GetRequiredService<IShellHost>();

    private async Task InTenantAsync(Func<IServiceProvider, Task> work)
    {
        var scope = await ShellHost.GetScopeAsync("zonedose");
        await scope.UsingAsync(s => work(s.ServiceProvider));
    }

    private Task CatchUpAsync() => InTenantAsync(s => s.GetRequiredService<GarminSegmentCatchUp>().RunAsync(Token));

    private static async Task SyncAsync(HttpClient client) =>
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);

    private async Task<(HttpClient Client, string UserId, string Key)> RiderAsync(params FakeActivity[] rides)
    {
        var (client, userId) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, rides);
        await SyncAsync(client);
        return (client, userId, key);
    }

    private static FakeActivity Ride(int daysAgo = 0) => (FakeActivity.New(Day.AddDays(-daysAgo)) with { Type = "road_biking" }).WithTrack(60);

    private static async Task<SegmentOut> CreateAsync(HttpClient client, long activityId)
    {
        var response = await client.PostAsync(Path, new { activity_id = activityId, from = 10, to = 40, name = "Synthetic stretch" });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SegmentOut>(Token))!;
    }

    private static async Task<SegmentOut> ReadAsync(HttpClient client, long id) =>
        (await client.GetFromJsonAsync<SegmentOut>($"{Path}/{id}", Token))!;

    private async Task ForgetAsync(string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        var prefix = orchard.ZonedoseTablePrefix;
        await using var cmd = new NpgsqlCommand($"DELETE FROM \"{prefix}_zonedose_garmin_segment_passes\" WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        await cmd.ExecuteNonQueryAsync(Token);
        await using var reset = new NpgsqlCommand(
            $"UPDATE \"{prefix}_zonedose_garmin_activities\" SET segments_rules = 0 WHERE user_id = $1", conn);
        reset.Parameters.AddWithValue(userId);
        await reset.ExecuteNonQueryAsync(Token);
    }

    [Fact]
    public async Task A_new_ride_adds_its_pass()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (first, second) = (Ride(1), Ride());
        var (user, _, key) = await RiderAsync(first);
        var segment = await CreateAsync(user, first.Id);

        orchard.Garmin.AddActivities(key, second);
        await SyncAsync(user);

        Assert.Equal([first.Id, second.Id], (await ReadAsync(user, segment.Id)).Ranking.Select(p => p.Activity_id).Order());
    }

    [Fact]
    public async Task The_catch_up_finishes_an_incomplete_segment()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, userId, _) = await RiderAsync(ride, Ride(1));
        long id = 0;
        await InTenantAsync(async s =>
        {
            var line = SegmentGeometry.Cut((await s.GetRequiredService<GarminTrackStore>().GetAsync(userId, ride.Id, Token))!, 10, 40);
            id = await s.GetRequiredService<GarminSegmentStore>().AddAsync(userId,
                new NewSegment("cycling", "custom", "Synthetic", "confirmed", line, null, null, null), DateTimeOffset.UtcNow, Token);
            await s.GetRequiredService<SegmentExaminer>().ExamineSegmentAsync(userId, new SegmentShape(id, "cycling", line), 1, Token);
        });
        Assert.False((await ReadAsync(user, id)).Complete);

        await CatchUpAsync();

        var segment = await ReadAsync(user, id);
        Assert.Equal((true, 2), (segment.Complete, segment.Passes));
    }

    [Fact]
    public async Task The_catch_up_runs_without_a_working_key()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, userId, key) = await RiderAsync(ride, Ride(1));
        var segment = await CreateAsync(user, ride.Id);
        orchard.Garmin.Revoke(key);
        await ForgetAsync(userId);
        Assert.Equal(0, (await ReadAsync(user, segment.Id)).Passes);

        await CatchUpAsync();

        Assert.Equal(2, (await ReadAsync(user, segment.Id)).Passes);
    }

    [Fact]
    public async Task A_ride_trimmed_on_Garmin_loses_its_pass()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (kept, trimmed) = (Ride(1), Ride());
        var (user, _, key) = await RiderAsync(kept, trimmed);
        var segment = await CreateAsync(user, kept.Id);
        Assert.Equal(2, segment.Passes);

        orchard.Garmin.Replace(key, trimmed.WithTrack(20) with { Distance = 5_000 });
        await SyncAsync(user);

        Assert.Equal(kept.Id, Assert.Single((await ReadAsync(user, segment.Id)).Ranking).Activity_id);
    }

    /// <summary>Edited on Garmin, and there is no track to read any more: no file, a broken one, or no position at all.</summary>
    [Theory]
    [InlineData("missing", false)]
    [InlineData("corrupt", false)]
    [InlineData("fit", true)]
    public async Task A_ride_edited_into_one_without_a_track_loses_its_pass(string file, bool indoor)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (kept, edited) = (Ride(1), Ride());
        var (user, _, key) = await RiderAsync(kept, edited);
        var segment = await CreateAsync(user, kept.Id);
        Assert.Equal(2, segment.Passes);

        orchard.Garmin.Replace(key, (indoor ? edited.WithMeasures() : edited) with { Distance = 5_000, File = file });
        await SyncAsync(user);

        Assert.Equal(kept.Id, Assert.Single((await ReadAsync(user, segment.Id)).Ranking).Activity_id);
    }

    [Fact]
    public async Task A_ride_changed_to_another_sport_loses_its_pass()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (kept, changed) = (Ride(1), Ride());
        var (user, _, key) = await RiderAsync(kept, changed);
        var segment = await CreateAsync(user, kept.Id);

        orchard.Garmin.Replace(key, changed with { Type = "running" });
        await SyncAsync(user);
        await CatchUpAsync();

        Assert.Equal(kept.Id, Assert.Single((await ReadAsync(user, segment.Id)).Ranking).Activity_id);
    }

    [Fact]
    public async Task A_ride_deleted_on_Garmin_loses_its_pass()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (kept, deleted) = (Ride(1), Ride());
        var (user, _, key) = await RiderAsync(kept, deleted);
        var segment = await CreateAsync(user, kept.Id);

        orchard.Garmin.Remove(key, deleted.Id);
        await SyncAsync(user);

        Assert.Equal(kept.Id, Assert.Single((await ReadAsync(user, segment.Id)).Ranking).Activity_id);
    }

    [Fact]
    public async Task Running_the_catch_up_twice_changes_nothing()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, userId, _) = await RiderAsync(ride, Ride(1));
        var segment = await CreateAsync(user, ride.Id);
        await ForgetAsync(userId);

        await InTenantAsync(async s =>
        {
            var examiner = s.GetRequiredService<SegmentExaminer>();
            Assert.Equal(1, await examiner.CatchUpAsync(userId, 1, Token));
            Assert.Equal(1, await examiner.CatchUpAsync(userId, 10, Token));
            Assert.Equal(0, await examiner.CatchUpAsync(userId, 10, Token));
        });

        Assert.Equal(segment.Ranking, (await ReadAsync(user, segment.Id)).Ranking);
    }

    [Fact]
    public async Task The_catch_up_is_registered_every_hour()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        IBackgroundTask[] tasks = [];
        await InTenantAsync(s =>
        {
            tasks = [.. s.GetServices<IBackgroundTask>()];
            return Task.CompletedTask;
        });

        var task = Assert.Single(tasks.OfType<GarminSegmentTask>());
        var attribute = (BackgroundTaskAttribute)Attribute.GetCustomAttribute(task.GetType(), typeof(BackgroundTaskAttribute))!;
        Assert.Equal("45 * * * *", attribute.Schedule);
    }
}
