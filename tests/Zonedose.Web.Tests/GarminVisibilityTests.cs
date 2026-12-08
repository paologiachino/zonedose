using System.Net;
using System.Net.Http.Json;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>Each activity's visibility: private until consent, the default after, and the owner's own choice.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminVisibilityTests(OrchardFixture orchard)
{
    private sealed record ActivityOut(long Id, string? Name, string Visibility);

    private sealed record DetailOut(ActivityOut Activity);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private string Activities => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_activities\"";

    private string Sharing => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_sharing\"";

    private async Task<(HttpClient Client, string UserId, string Key)> ConnectedUserAsync()
    {
        var (client, userId) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, userId, key);
    }

    private static async Task SyncAsync(HttpClient client) =>
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);

    private static async Task<ActivityOut[]> ListAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!;

    private static Task<HttpResponseMessage> PatchAsync(HttpClient client, long id, object? body) =>
        client.SendApiAsync(HttpMethod.Patch, $"/api/garmin/activities/{id}", body);

    /// <summary>A consent written straight into the table, so these tests do not depend on the sharing endpoints.</summary>
    private async Task ConsentAsync(string userId, string defaultVisibility, string version = "1")
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"""
            INSERT INTO {Sharing} (user_id, consented_at, consent_version, default_visibility, updated_at)
            VALUES ($1, now(), $2, $3, now())
            """, conn);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(version);
        cmd.Parameters.AddWithValue(defaultVisibility);
        await cmd.ExecuteNonQueryAsync(Token);
    }

    private async Task<DateTimeOffset?> ChosenAtAsync(string userId, long activityId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(
            $"SELECT visibility_chosen_at FROM {Activities} WHERE user_id = $1 AND activity_id = $2", conn);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(activityId);
        return await cmd.ExecuteScalarAsync(Token) is DateTime at ? new DateTimeOffset(at, TimeSpan.Zero) : null;
    }

    [Fact]
    public async Task New_activities_are_private_without_consent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day), FakeActivity.New(Day.AddDays(-1)));
        await SyncAsync(user);

        var list = await ListAsync(user);

        Assert.Equal(2, list.Length);
        Assert.All(list, a => Assert.Equal("private", a.Visibility));
    }

    [Theory]
    [InlineData("public")]
    [InlineData("private")]
    public async Task New_activities_take_the_default_visibility_with_consent(string defaultVisibility)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, key) = await ConnectedUserAsync();
        await ConsentAsync(userId, defaultVisibility);
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day));
        await SyncAsync(user);

        Assert.Equal(defaultVisibility, Assert.Single(await ListAsync(user)).Visibility);
    }

    [Fact]
    public async Task An_old_consent_version_syncs_activities_as_private()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, key) = await ConnectedUserAsync();
        await ConsentAsync(userId, "public", version: "0");
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day));
        await SyncAsync(user);

        Assert.Equal("private", Assert.Single(await ListAsync(user)).Visibility);
    }

    [Fact]
    public async Task The_owner_switches_one_activity()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day);
        var other = FakeActivity.New(Day.AddDays(-1));
        orchard.Garmin.AddActivities(key, ride, other);
        await SyncAsync(user);

        var response = await PatchAsync(user, ride.Id, new { visibility = "public" });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("public", (await response.Content.ReadFromJsonAsync<ActivityOut>(Token))!.Visibility);
        Assert.Equal("public", (await user.GetFromJsonAsync<DetailOut>($"/api/garmin/activities/{ride.Id}", Token))!.Activity.Visibility);
        Assert.Equal([("public"), ("private")], (await ListAsync(user)).Select(a => a.Visibility));
        Assert.NotNull(await ChosenAtAsync(userId, ride.Id));
        Assert.Null(await ChosenAtAsync(userId, other.Id));
    }

    [Fact]
    public async Task A_choice_survives_a_resync_of_a_changed_activity()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day);
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);
        Assert.Equal(HttpStatusCode.OK, (await PatchAsync(user, ride.Id, new { visibility = "public" })).StatusCode);
        var chosenAt = await ChosenAtAsync(userId, ride.Id);

        orchard.Garmin.Replace(key, ride with { Name = "Synthetic renamed run" });
        await SyncAsync(user);

        var stored = Assert.Single(await ListAsync(user));
        Assert.Equal("Synthetic renamed run", stored.Name);
        Assert.Equal("public", stored.Visibility);
        Assert.Equal(chosenAt, await ChosenAtAsync(userId, ride.Id));
    }

    [Fact]
    public async Task A_ride_hidden_by_hand_stays_hidden_after_a_resync_with_consent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, key) = await ConnectedUserAsync();
        await ConsentAsync(userId, "public");
        var ride = FakeActivity.New(Day);
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);
        Assert.Equal("public", Assert.Single(await ListAsync(user)).Visibility);
        Assert.Equal(HttpStatusCode.OK, (await PatchAsync(user, ride.Id, new { visibility = "private" })).StatusCode);
        var chosenAt = await ChosenAtAsync(userId, ride.Id);

        orchard.Garmin.Replace(key, ride with { Name = "Synthetic renamed run" });
        await SyncAsync(user);

        var stored = Assert.Single(await ListAsync(user));
        Assert.Equal("Synthetic renamed run", stored.Name);
        Assert.Equal("private", stored.Visibility);
        Assert.Equal(chosenAt, await ChosenAtAsync(userId, ride.Id));
    }

    [Fact]
    public async Task An_unknown_visibility_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day);
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await PatchAsync(user, ride.Id, new { visibility = "friends" })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await PatchAsync(user, ride.Id, new { visibility = (string?)null })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await PatchAsync(user, ride.Id, new { })).StatusCode);
        Assert.Equal("private", Assert.Single(await ListAsync(user)).Visibility);
    }

    [Fact]
    public async Task Someone_else_s_activity_cannot_be_switched()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day);
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(alice);
        var (bob, _) = await orchard.ActiveUserAsync();
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        Assert.Equal(HttpStatusCode.NotFound, (await PatchAsync(bob, ride.Id, new { visibility = "public" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(pending, ride.Id, new { visibility = "public" })).StatusCode);
        Assert.Equal("private", Assert.Single(await ListAsync(alice)).Visibility);
    }
}
