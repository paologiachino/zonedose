using System.Net;
using System.Net.Http.Json;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>Bringing activities from (the fake) Garmin, and who can see them.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSyncTests(OrchardFixture orchard)
{
    private sealed record SyncOut(int Fetched, int Added, int Updated, int Removed, int Tracks_added, DateTimeOffset Synced_at);

    private sealed record ActivityOut(
        long Id, string? Name, string? Type, DateTimeOffset Start_time, double? Duration_s, double? Distance_m,
        double? Elevation_gain_m, double? Average_hr, double? Max_hr, double? Calories, double? Start_lat, double? Start_lon);

    private sealed record KeyStatus(bool Connected, DateTimeOffset? Last_sync_at, string? Last_sync_error);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private string Table => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_activities\"";

    private static readonly DateTime Day = new(2026, 11, 1, 6, 30, 0, DateTimeKind.Utc);

    /// <summary>An active user with a key saved, valid on the fake Garmin.</summary>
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

    [Fact]
    public async Task Only_active_users_with_a_key_can_sync()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        var (withoutKey, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsync("/api/garmin/sync")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.PostAsync("/api/garmin/sync")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync("/api/garmin/activities", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await withoutKey.PostAsync("/api/garmin/sync")).StatusCode);
    }

    [Fact]
    public async Task A_sync_brings_the_activities_and_the_next_one_only_what_is_new()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var older = FakeActivity.New(Day, "Synthetic easy run");
        var newer = FakeActivity.New(Day.AddDays(2), "Synthetic long run");
        orchard.Garmin.AddActivities(key, older, newer);

        var first = await SyncAsync(user);
        Assert.Equal((2, 2), (first.Fetched, first.Added));

        var list = (await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!;
        Assert.Equal([newer.Id, older.Id], list.Select(a => a.Id));
        var top = list[0];
        Assert.Equal("Synthetic long run", top.Name);
        Assert.Equal("running", top.Type);
        Assert.Equal(new DateTimeOffset(newer.StartUtc), top.Start_time);
        Assert.Equal(10_000, top.Distance_m);
        Assert.Equal(150, top.Average_hr);
        Assert.Equal(45.07, top.Start_lat);

        // Later: one new activity; a sync the user asks for reads the whole list
        var latest = FakeActivity.New(Day.AddDays(5));
        orchard.Garmin.AddActivities(key, latest);
        var second = await SyncAsync(user);
        Assert.Equal((1, 0, 0), (second.Added, second.Updated, second.Removed));
        Assert.DoesNotContain("startDate=", orchard.Garmin.ActivityRequests.Last(), StringComparison.Ordinal);
        Assert.Equal(3, (await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!.Length);

        var status = (await user.GetFromJsonAsync<KeyStatus>("/api/garmin/key", Token))!;
        Assert.NotNull(status.Last_sync_at);
        Assert.Null(status.Last_sync_error);
    }

    [Fact]
    public async Task A_long_history_is_read_page_by_page_and_listed_back_in_pages()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(key, [.. Enumerable.Range(0, 150).Select(i => FakeActivity.New(Day.AddHours(-i * 12)))]);

        var sync = await SyncAsync(user);

        Assert.Equal((150, 150), (sync.Fetched, sync.Added));
        var page1 = (await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities?limit=100", Token))!;
        var before = Uri.EscapeDataString(page1[^1].Start_time.ToString("O"));
        var page2 = (await user.GetFromJsonAsync<ActivityOut[]>($"/api/garmin/activities?limit=100&before={before}", Token))!;
        Assert.Equal(100, page1.Length);
        Assert.Equal(50, page2.Length);
        Assert.Empty(page1.Select(a => a.Id).Intersect(page2.Select(a => a.Id)));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync("/api/garmin/activities?limit=1000", Token)).StatusCode);
    }

    [Fact]
    public async Task A_revoked_key_or_garmin_down_is_reported_and_remembered()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();

        orchard.Garmin.Down = true;
        try
        {
            Assert.Equal(HttpStatusCode.BadGateway, (await user.PostAsync("/api/garmin/sync")).StatusCode);
        }
        finally
        {
            orchard.Garmin.Down = false;
        }

        orchard.Garmin.Revoke(key);
        Assert.Equal(HttpStatusCode.Conflict, (await user.PostAsync("/api/garmin/sync")).StatusCode);
        var status = (await user.GetFromJsonAsync<KeyStatus>("/api/garmin/key", Token))!;
        Assert.NotNull(status.Last_sync_at);
        Assert.Contains("refused", status.Last_sync_error, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Neither_the_key_nor_the_token_reaches_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day));
        await SyncAsync(user);

        var secrets = orchard.Garmin.IssuedTokens.Append(key).ToArray();
        Assert.DoesNotContain(orchard.Logs.Lines, line => secrets.Any(s => line.Contains(s, StringComparison.Ordinal)));
    }

    [Fact]
    public async Task Each_user_sees_only_their_own_activities()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId, aliceKey) = await ConnectedUserAsync();
        var (bob, bobId, _) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(aliceKey, FakeActivity.New(Day), FakeActivity.New(Day.AddDays(1)));
        await SyncAsync(alice);
        await SyncAsync(bob);

        Assert.Empty((await bob.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!);
        // No WHERE clause: only the policy decides what the app role sees
        Assert.Equal(2, await VisibleRowsAsync(aliceId));
        Assert.Equal(0, await VisibleRowsAsync(bobId));
        Assert.Equal(0, await VisibleRowsAsync(null));
    }

    private async Task<long> VisibleRowsAsync(string? userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        if (userId is not null)
        {
            await using var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn, tx);
            set.Parameters.AddWithValue(userId);
            await set.ExecuteNonQueryAsync(Token);
        }
        await using var count = new NpgsqlCommand($"SELECT count(*) FROM {Table}", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }

    [Fact]
    public async Task Changes_and_deletions_made_on_garmin_reach_zonedose()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var renamed = FakeActivity.New(Day.AddDays(-40), "Synthetic ride").WithTrack(5);
        var trimmed = FakeActivity.New(Day.AddDays(-20), "Synthetic run").WithTrack(5);
        var deleted = FakeActivity.New(Day.AddDays(-10), "Synthetic duplicate").WithTrack(5);
        var untouched = FakeActivity.New(Day, "Synthetic walk").WithTrack(5);
        orchard.Garmin.AddActivities(key, renamed, trimmed, deleted, untouched);
        Assert.Equal(4, (await SyncAsync(user)).Tracks_added);
        var downloads = orchard.Garmin.Downloads.Count;

        orchard.Garmin.Replace(key, renamed with { Name = "Synthetic gravel ride", Type = "gravel_cycling" });
        orchard.Garmin.Replace(key, trimmed with { Distance = 8_000 });
        orchard.Garmin.Remove(key, deleted.Id);
        var sync = await SyncAsync(user);

        Assert.Equal((3, 0, 2, 1), (sync.Fetched, sync.Added, sync.Updated, sync.Removed));
        var list = (await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!;
        Assert.Equal([untouched.Id, trimmed.Id, renamed.Id], list.Select(a => a.Id));
        Assert.Equal(("Synthetic gravel ride", "gravel_cycling"), (list[2].Name, list[2].Type));
        Assert.Equal(8_000, list[1].Distance_m);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"/api/garmin/activities/{deleted.Id}/track", Token)).StatusCode);
        // Only the trimmed activity's recording changed: its track alone is fetched again
        Assert.Equal([trimmed.Id], orchard.Garmin.Downloads.Skip(downloads));
    }

    [Fact]
    public async Task An_empty_list_from_garmin_deletes_nothing()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var run = FakeActivity.New(Day);
        orchard.Garmin.AddActivities(key, run);
        await SyncAsync(user);

        orchard.Garmin.Remove(key, run.Id);
        var sync = await SyncAsync(user);

        Assert.Equal(0, sync.Removed);
        Assert.Single((await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!);
    }

    private sealed record SportActivityOut(long Id, string? Name, string? Type, string Sport);

    private sealed record SportOut(string Sport, int Count, TypeCountOut[] Types);

    private sealed record TypeCountOut(string Type, int Count);

    [Fact]
    public async Task Activities_are_grouped_by_sport_and_filtered_by_name_sport_type_and_period()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var easy = FakeActivity.New(Day, "Synthetic easy run");
        var trail = FakeActivity.New(Day.AddDays(3), "Synthetic Trail 100%") with { Type = "trail_running" };
        var gravel = FakeActivity.New(Day.AddDays(5), "Synthetic gravel loop") with { Type = "gravel_cycling" };
        var yoga = FakeActivity.New(Day.AddDays(8), "Synthetic stretch") with { Type = "yoga" };
        var odd = FakeActivity.New(Day.AddDays(9), "Synthetic something") with { Type = "made_up_sport" };
        orchard.Garmin.AddActivities(key, easy, trail, gravel, yoga, odd);
        await SyncAsync(user);

        var sports = (await user.GetFromJsonAsync<SportOut[]>("/api/garmin/sports", Token))!;
        Assert.Equal(["running", "cycling", "fitness", "other"], sports.Select(s => s.Sport));
        Assert.Equal(2, sports[0].Count);
        Assert.Equal(["running", "trail_running"], sports[0].Types.Select(t => t.Type).Order());

        async Task<long[]> Ids(string query) =>
            [.. (await user.GetFromJsonAsync<SportActivityOut[]>("/api/garmin/activities?" + query, Token))!.Select(a => a.Id)];

        Assert.Equal("cycling", (await user.GetFromJsonAsync<SportActivityOut[]>("/api/garmin/activities", Token))!
            .Single(a => a.Id == gravel.Id).Sport);
        Assert.Equal([trail.Id, easy.Id], await Ids("sport=running"));
        Assert.Equal([trail.Id], await Ids("sport=running&type=trail_running"));
        Assert.Empty(await Ids("sport=cycling&type=trail_running"));
        Assert.Equal([odd.Id], await Ids("sport=other"));
        Assert.Empty(await Ids("sport=swimming"));
        Assert.Equal([gravel.Id], await Ids("q=GRAVEL"));
        // % and _ are matched as they are, not as wildcards
        Assert.Equal([trail.Id], await Ids("q=" + Uri.EscapeDataString("100%")));
        Assert.Empty(await Ids("q=" + Uri.EscapeDataString("s_n")));
        // Local start dates: the fake's local time is UTC+2, the same day here
        Assert.Equal([gravel.Id, trail.Id], await Ids("from=2026-11-04&to=2026-11-06"));
        Assert.Equal([gravel.Id], await Ids("from=2026-11-04&to=2026-11-06&sport=cycling&q=loop"));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync("/api/garmin/activities?sport=chess", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync("/api/garmin/activities?from=2026-11-06&to=2026-11-04", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync("/api/garmin/activities?q=" + new string('x', 101), Token)).StatusCode);
    }

    [Theory]
    [InlineData("running", "running")]
    [InlineData("treadmill_running", "running")]
    [InlineData("trail_running", "running")]
    [InlineData("road_biking", "cycling")]
    [InlineData("indoor_cycling", "cycling")]
    [InlineData("virtual_ride", "cycling")]
    [InlineData("virtual_run", "running")]
    [InlineData("cyclocross", "cycling")]
    [InlineData("enduro_mtb", "cycling")]
    [InlineData("e_enduro_mtb", "cycling")]
    [InlineData("inline_skating", "other")]
    [InlineData("skating_ws", "winter")]
    [InlineData("lap_swimming", "swimming")]
    [InlineData("open_water_swimming", "swimming")]
    [InlineData("hiking", "walking")]
    [InlineData("strength_training", "fitness")]
    [InlineData("indoor_rowing", "fitness")]
    [InlineData("stand_up_paddleboarding", "water")]
    [InlineData("resort_skiing_snowboarding_ws", "winter")]
    [InlineData("multi_sport", "other")]
    [InlineData(null, "other")]
    public void Garmin_types_fall_into_sport_categories(string? type, string sport) =>
        Assert.Equal(sport, Zonedose.Garmin.Activities.GarminSports.Of(type));
}
