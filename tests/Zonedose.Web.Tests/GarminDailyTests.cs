using System.Net;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>Daily health metrics: synced with the activities, read back by their owner only.</summary>
[Collection(OrchardCollection.Name)]
public sealed partial class GarminDailyTests(OrchardFixture orchard)
{
    private sealed record SyncOut(int Days_synced, int Tracks_added);

    private sealed record DayOut(
        DateOnly Date, int? Resting_hr, int? Stress_avg, int? Body_battery_high, int? Body_battery_low, int? Steps,
        string? Hrv_status, int? Hrv_last_night, int? Hrv_weekly_avg, int? Hrv_balanced_low, int? Hrv_balanced_high,
        int? Sleep_score, string? Sleep_quality, int? Sleep_s, int? Deep_sleep_s, double? Vo2max);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private DateOnly Today => DateOnly.FromDateTime(orchard.Clock.GetUtcNow().UtcDateTime);

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

    private async Task<(HttpClient Client, string Id, string Key)> ConnectedUserAsync()
    {
        var (client, id) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, id, key);
    }

    private static async Task<SyncOut> SyncAsync(HttpClient client)
    {
        var response = await client.PostAsync("/api/garmin/sync");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SyncOut>(Token))!;
    }

    private Task<DayOut[]?> DaysAsync(HttpClient client, DateOnly from, DateOnly to) =>
        client.GetFromJsonAsync<DayOut[]>($"/api/garmin/daily?from={Iso(from)}&to={Iso(to)}", Token);

    [Fact]
    public async Task The_sync_saves_each_source_and_the_api_picks_the_main_figures()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-1);
        orchard.Garmin.AddDays(key, new FakeDay(day, RestingHr: 49, HrvStatus: "UNBALANCED", SleepScore: 77, Vo2Max: 53.6));

        Assert.Equal(4, (await SyncAsync(user)).Days_synced);

        var d = Assert.Single((await DaysAsync(user, day, day))!);
        Assert.Equal(day, d.Date);
        Assert.Equal(49, d.Resting_hr);
        Assert.Equal(31, d.Stress_avg);
        Assert.Equal((88, 21), (d.Body_battery_high, d.Body_battery_low));
        Assert.Equal(9876, d.Steps);
        Assert.Equal("UNBALANCED", d.Hrv_status);
        Assert.Equal((55, 58), (d.Hrv_last_night, d.Hrv_weekly_avg));
        Assert.Equal((50, 70), (d.Hrv_balanced_low, d.Hrv_balanced_high));
        Assert.Equal((77, "GOOD"), (d.Sleep_score, d.Sleep_quality));
        Assert.Equal((27000, 5400), (d.Sleep_s, d.Deep_sleep_s));
        Assert.Equal(53.6, d.Vo2max);
    }

    [Fact]
    public async Task The_first_sync_reads_a_year_in_ranges_garmin_accepts_and_the_next_only_the_last_days()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.AddDays(key, new FakeDay(Today.AddDays(-300)), new FakeDay(Today.AddDays(-5)));
        while (orchard.Garmin.DailyRequests.TryDequeue(out _))
        {
        }

        // The fake answers 400 to a range longer than documented: both days arriving proves the split
        Assert.Equal(8, (await SyncAsync(user)).Days_synced);
        Assert.Equal(2, (await DaysAsync(user, Today.AddDays(-365), Today))!.Length);
        Assert.Equal(12, orchard.Garmin.DailyRequests.Count(r => r.Contains("dailySleepSummariesByDate", StringComparison.Ordinal)));

        while (orchard.Garmin.DailyRequests.TryDequeue(out _))
        {
        }
        await SyncAsync(user);
        // Every source was read up to today: only the last two days again
        var resumeFrom = Iso(Today.AddDays(-2));
        Assert.Equal(4, orchard.Garmin.DailyRequests.Count);
        Assert.All(orchard.Garmin.DailyRequests, r => Assert.Equal(resumeFrom, FirstDate().Match(r).Value));
    }

    [Fact]
    public async Task A_first_sync_cut_short_by_garmin_resumes_each_source_where_it_stopped()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var old = Today.AddDays(-300);
        orchard.Garmin.AddDays(key, new FakeDay(old), new FakeDay(Today.AddDays(-1)));
        orchard.Garmin.DailyBusy["sleep"] = true;
        try
        {
            // Summary and HRV are read, then sleep gets 429: the rest waits
            Assert.Equal(4, (await SyncAsync(user)).Days_synced);
        }
        finally
        {
            orchard.Garmin.DailyBusy.TryRemove("sleep", out _);
        }
        var cut = Assert.Single((await DaysAsync(user, old, old))!);
        Assert.Equal(55, cut.Hrv_last_night);
        Assert.Null(cut.Sleep_score);
        while (orchard.Garmin.DailyRequests.TryDequeue(out _))
        {
        }

        // Sleep and VO2 max were never read: they get their whole year now;
        // summary and HRV only their last days
        // 1 + 1 recent days of summary and HRV, 2 + 2 of sleep and VO2 max
        Assert.Equal(6, (await SyncAsync(user)).Days_synced);
        var resumed = Assert.Single((await DaysAsync(user, old, old))!);
        Assert.Equal(81, resumed.Sleep_score);
        Assert.Equal(52.4, resumed.Vo2max);
        Assert.Equal(12, orchard.Garmin.DailyRequests.Count(r => r.Contains("dailySleepSummariesByDate", StringComparison.Ordinal)));
        Assert.Single(orchard.Garmin.DailyRequests, r => r.Contains("hrv-service", StringComparison.Ordinal));
    }

    [Fact]
    public async Task When_garmin_limits_requests_the_daily_metrics_come_before_the_tracks()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        await SyncAsync(user);   // the first year of (no) metrics, read without a limit
        orchard.Garmin.AddDays(key, new FakeDay(Today.AddDays(-1)));
        orchard.Garmin.AddActivities(key,
            [.. Enumerable.Range(1, 10).Select(i => FakeActivity.New(Today.ToDateTime(TimeOnly.MinValue).AddDays(-i).AddHours(7)).WithTrack(3))]);

        // 10 requests: the activity list, 4 for the metrics, then 5 tracks before the 429
        orchard.Garmin.RequestBudget = 10;
        SyncOut sync;
        try
        {
            sync = await SyncAsync(user);
        }
        finally
        {
            orchard.Garmin.RequestBudget = null;
        }

        Assert.Equal(4, sync.Days_synced);
        Assert.Equal(5, sync.Tracks_added);
    }

    [Fact]
    public async Task A_source_garmin_has_nothing_for_leaves_only_its_figures_empty()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-2);
        orchard.Garmin.AddDays(key, new FakeDay(day));
        orchard.Garmin.Lacks(key, "hrv");

        Assert.Equal(3, (await SyncAsync(user)).Days_synced);

        var d = Assert.Single((await DaysAsync(user, day, day))!);
        Assert.Null(d.Hrv_status);
        Assert.Null(d.Hrv_last_night);
        Assert.Equal(81, d.Sleep_score);

        // Nothing came, yet the year was read: the next sync asks HRV for the last days only
        while (orchard.Garmin.DailyRequests.TryDequeue(out _))
        {
        }
        await SyncAsync(user);
        Assert.Single(orchard.Garmin.DailyRequests, r => r.Contains("hrv-service", StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_range_is_checked_and_defaults_to_the_last_30_days()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.AddDays(key, new FakeDay(Today.AddDays(-3)), new FakeDay(Today.AddDays(-40)));
        await SyncAsync(user);

        Assert.Single((await user.GetFromJsonAsync<DayOut[]>("/api/garmin/daily", Token))!);
        Assert.Equal(HttpStatusCode.UnprocessableEntity,
            (await user.GetAsync($"/api/garmin/daily?from={Iso(Today)}&to={Iso(Today.AddDays(-1))}", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity,
            (await user.GetAsync($"/api/garmin/daily?from={Iso(Today.AddDays(-366))}&to={Iso(Today)}", Token)).StatusCode);
    }

    [Fact]
    public async Task Each_user_sees_only_their_own_days()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId, key) = await ConnectedUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        orchard.Garmin.AddDays(key, new FakeDay(Today.AddDays(-1)));
        await SyncAsync(alice);

        Assert.Empty((await bob.GetFromJsonAsync<DayOut[]>("/api/garmin/daily", Token))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync("/api/garmin/daily", Token)).StatusCode);
        // No WHERE clause: only the policy decides what the app role sees
        Assert.Equal(4, await VisibleRowsAsync(aliceId));
        Assert.Equal(0, await VisibleRowsAsync(bobId));
    }

    private async Task<long> VisibleRowsAsync(string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        await using (var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn, tx))
        {
            set.Parameters.AddWithValue(userId);
            await set.ExecuteNonQueryAsync(Token);
        }
        await using var count = new NpgsqlCommand($"SELECT count(*) FROM \"{orchard.ZonedoseTablePrefix}_zonedose_garmin_daily\"", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }

    [GeneratedRegex(@"\d{4}-\d{2}-\d{2}")]
    private static partial Regex FirstDate();
}
