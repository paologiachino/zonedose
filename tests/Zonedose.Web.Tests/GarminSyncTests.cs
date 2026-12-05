using System.Net;
using System.Net.Http.Json;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>Bringing activities from (the fake) Garmin, and who can see them.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSyncTests(OrchardFixture orchard)
{
    private sealed record SyncOut(int Fetched, int Added, DateTimeOffset Synced_at);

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

        // Later: one new activity; the sync starts from the day before the latest
        var latest = FakeActivity.New(Day.AddDays(5));
        orchard.Garmin.AddActivities(key, latest);
        var second = await SyncAsync(user);
        Assert.Equal(1, second.Added);
        Assert.Contains("startDate=2026-11-02", orchard.Garmin.ActivityRequests.Last(), StringComparison.Ordinal);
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
}
