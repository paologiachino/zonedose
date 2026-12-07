using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OrchardCore.BackgroundTasks;
using OrchardCore.Environment.Shell;
using OrchardCore.Environment.Shell.Scope;
using Zonedose.Garmin.Activities;

namespace Zonedose.Web.Tests;

/// <summary>The hourly sync: whom it syncs, whom it leaves alone.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminScheduledSyncTests(OrchardFixture orchard)
{
    private sealed record ActivityOut(long Id);

    private sealed record KeyStatus(bool Connected, string? Last_sync_error, bool Key_rejected);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 1, 7, 0, 0, DateTimeKind.Utc);

    private async Task<(HttpClient Client, string Id, string Key)> ConnectedUserAsync()
    {
        var (client, id) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, id, key);
    }

    /// <summary>Runs the scheduled work in the zonedose tenant, as Orchard's background service does.</summary>
    private async Task RunScheduledSyncAsync(bool full = false)
    {
        var scope = await ShellHost.GetScopeAsync("zonedose");
        await scope.UsingAsync(s => s.ServiceProvider.GetRequiredService<GarminScheduledSync>().RunAsync(Token, full));
    }

    private IShellHost ShellHost => orchard.Factory.Services.GetRequiredService<IShellHost>();

    private int TokenRequestsFor(string key) => orchard.Garmin.TokenRequests.Count(k => k == key);

    [Fact]
    public async Task The_task_is_registered_in_the_tenant_with_an_hourly_schedule()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var scope = await ShellHost.GetScopeAsync("zonedose");
        IBackgroundTask[] tasks = [];
        await scope.UsingAsync(s =>
        {
            tasks = [.. s.ServiceProvider.GetServices<IBackgroundTask>()];
            return Task.CompletedTask;
        });

        var task = Assert.Single(tasks.OfType<GarminSyncTask>());
        var attribute = (BackgroundTaskAttribute)Attribute.GetCustomAttribute(task.GetType(), typeof(BackgroundTaskAttribute))!;
        Assert.Equal("15 * * * *", attribute.Schedule);
    }

    [Fact]
    public async Task It_brings_the_new_activities_of_every_connected_user()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, aliceKey) = await ConnectedUserAsync();
        var (bob, _, bobKey) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(aliceKey, FakeActivity.New(Day), FakeActivity.New(Day.AddDays(1)));
        orchard.Garmin.AddActivities(bobKey, FakeActivity.New(Day.AddDays(2)));

        await RunScheduledSyncAsync();

        Assert.Equal(2, (await alice.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!.Length);
        Assert.Single((await bob.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!);
    }

    [Fact]
    public async Task A_refused_key_is_left_alone_until_a_new_one_is_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.Revoke(key);

        await RunScheduledSyncAsync();
        var status = (await user.GetFromJsonAsync<KeyStatus>("/api/garmin/key", Token))!;
        Assert.True(status.Key_rejected);
        var asked = TokenRequestsFor(key);

        // Next hour: Garmin is not asked again with the refused key
        await RunScheduledSyncAsync();
        Assert.Equal(asked, TokenRequestsFor(key));

        // A new key clears the flag, and the next run syncs again
        var fresh = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        orchard.Garmin.AddActivities(fresh, FakeActivity.New(Day));
        Assert.Equal(HttpStatusCode.OK, (await user.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = fresh })).StatusCode);
        Assert.False((await user.GetFromJsonAsync<KeyStatus>("/api/garmin/key", Token))!.Key_rejected);
        await RunScheduledSyncAsync();
        Assert.Single((await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!);
    }

    [Fact]
    public async Task A_disabled_user_is_not_synced()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var admin = await orchard.AdminAsync();
        var (_, id, key) = await ConnectedUserAsync();
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync($"/api/admin/users/{id}/disable")).StatusCode);
        var asked = TokenRequestsFor(key);

        await RunScheduledSyncAsync();

        Assert.Equal(asked, TokenRequestsFor(key));
    }

    [Fact]
    public async Task One_user_failing_does_not_stop_the_others()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (_, _, brokenKey) = await ConnectedUserAsync();
        var (fine, _, fineKey) = await ConnectedUserAsync();
        orchard.Garmin.Revoke(brokenKey);
        orchard.Garmin.AddActivities(fineKey, FakeActivity.New(Day));

        await RunScheduledSyncAsync();

        Assert.Single((await fine.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!);
    }

    [Fact]
    public void Only_the_run_at_a_quarter_past_three_utc_is_a_full_sync()
    {
        Assert.True(GarminScheduledSync.IsFullSyncTime(new DateTimeOffset(2026, 12, 7, 3, 15, 0, TimeSpan.Zero)));
        Assert.True(GarminScheduledSync.IsFullSyncTime(new DateTimeOffset(2026, 12, 7, 4, 15, 0, TimeSpan.FromHours(1))));
        Assert.False(GarminScheduledSync.IsFullSyncTime(new DateTimeOffset(2026, 12, 7, 4, 15, 0, TimeSpan.Zero)));
    }

    [Fact]
    public async Task Hourly_runs_read_only_the_latest_days_and_the_daily_full_run_sees_older_changes()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var old = FakeActivity.New(Day.AddDays(-30), "Synthetic old run");
        orchard.Garmin.AddActivities(key, old, FakeActivity.New(Day));
        await RunScheduledSyncAsync();

        orchard.Garmin.Replace(key, old with { Name = "Synthetic old run, renamed" });
        await RunScheduledSyncAsync();
        Assert.Contains("startDate=", orchard.Garmin.ActivityRequests.Last(), StringComparison.Ordinal);
        Assert.Equal("Synthetic old run", (await NamesAsync(user))[old.Id]);

        await RunScheduledSyncAsync(full: true);
        Assert.DoesNotContain("startDate=", orchard.Garmin.ActivityRequests.Last(), StringComparison.Ordinal);
        Assert.Equal("Synthetic old run, renamed", (await NamesAsync(user))[old.Id]);
    }

    private sealed record NamedActivityOut(long Id, string? Name);

    private static async Task<Dictionary<long, string?>> NamesAsync(HttpClient user) =>
        (await user.GetFromJsonAsync<NamedActivityOut[]>("/api/garmin/activities", Token))!.ToDictionary(a => a.Id, a => a.Name);
}
