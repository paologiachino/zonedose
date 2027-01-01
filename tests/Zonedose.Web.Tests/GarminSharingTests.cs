using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Environment.Shell.Scope;
using Zonedose.Garmin.Activities;

namespace Zonedose.Web.Tests;

/// <summary>The consent to share activities: given, kept, withdrawn, and tied to the version of the explanation.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSharingTests(OrchardFixture orchard)
{
    private sealed record SharingOut(DateTimeOffset? Consented_at, string Default_visibility);

    private sealed record ActivityOut(long Id, string Visibility);

    private sealed record PublishOut(int Changed);

    private const string Path = "/api/garmin/sharing";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private string Sharing => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_sharing\"";

    private static async Task<SharingOut> GetAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<SharingOut>(Path, Token))!;

    private static async Task<SharingOut> PutAsync(HttpClient client, bool consent, string defaultVisibility)
    {
        var response = await client.SendApiAsync(HttpMethod.Put, Path, new { consent, default_visibility = defaultVisibility });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SharingOut>(Token))!;
    }

    private static void AssertNear(DateTimeOffset expected, DateTimeOffset? actual) =>
        Assert.InRange(actual!.Value, expected.AddMilliseconds(-1), expected.AddMilliseconds(1));

    private async Task<string?> VersionAsync(string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"SELECT consent_version FROM {Sharing} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        return await cmd.ExecuteScalarAsync(Token) as string;
    }

    private async Task SetVersionAsync(string userId, string version)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"UPDATE {Sharing} SET consent_version = $2 WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(version);
        Assert.Equal(1, await cmd.ExecuteNonQueryAsync(Token));
    }

    [Fact]
    public async Task Without_a_choice_there_is_no_consent_and_the_default_is_public()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(new SharingOut(null, "public"), await GetAsync(user));
    }

    [Fact]
    public async Task Consent_is_given_kept_and_withdrawn()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var given = orchard.Clock.GetUtcNow();

        var first = await PutAsync(user, true, "public");
        AssertNear(given, first.Consented_at);
        Assert.Equal("public", first.Default_visibility);

        orchard.Clock.Advance(TimeSpan.FromMinutes(5));
        var changed = await PutAsync(user, true, "private");
        Assert.Equal(first.Consented_at, changed.Consented_at);
        Assert.Equal("private", changed.Default_visibility);
        Assert.Equal(changed, await GetAsync(user));

        var withdrawn = await PutAsync(user, false, "private");
        Assert.Null(withdrawn.Consented_at);
        Assert.Equal(withdrawn, await GetAsync(user));
    }

    [Fact]
    public async Task An_old_consent_version_reads_as_no_consent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId) = await orchard.ActiveUserAsync();
        await PutAsync(user, true, "public");
        await SetVersionAsync(userId, "0");

        Assert.Null((await GetAsync(user)).Consented_at);

        orchard.Clock.Advance(TimeSpan.FromMinutes(5));
        var again = await PutAsync(user, true, "public");
        AssertNear(orchard.Clock.GetUtcNow(), again.Consented_at);
        Assert.Equal("1", await VersionAsync(userId));
    }

    [Fact]
    public async Task A_consent_reaches_newly_synced_activities()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await user.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        await PutAsync(user, true, "public");
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day));

        Assert.Equal(HttpStatusCode.OK, (await user.PostAsync("/api/garmin/sync")).StatusCode);

        var activity = Assert.Single((await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!);
        Assert.Equal("public", activity.Visibility);
    }

    [Fact]
    public async Task Incomplete_or_unknown_choices_are_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        foreach (var body in new object[] { new { default_visibility = "public" }, new { consent = true }, new { consent = true, default_visibility = "friends" } })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.SendApiAsync(HttpMethod.Put, Path, body)).StatusCode);
        }
        Assert.Equal(new SharingOut(null, "public"), await GetAsync(user));
    }

    [Fact]
    public async Task The_app_role_sees_only_its_own_sharing_row()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        await PutAsync(alice, true, "public");
        await PutAsync(bob, false, "private");

        // No WHERE clause: only the policy decides what is visible
        Assert.Equal(1, await VisibleRowsAsync(aliceId));
        Assert.Equal(1, await VisibleRowsAsync(bobId));
        Assert.Equal(0, await VisibleRowsAsync("someone-else"));
        Assert.Equal(0, await VisibleRowsAsync(null));
    }

    [Fact]
    public async Task Only_active_users_reach_sharing()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.SendApiAsync(HttpMethod.Put, Path, new { consent = true, default_visibility = "public" })).StatusCode);
    }

    private async Task<(HttpClient Client, string UserId)> SyncedUserAsync(params FakeActivity[] activities)
    {
        var (client, userId) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, activities);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        return (client, userId);
    }

    private static async Task<Dictionary<long, string>> VisibilitiesAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!.ToDictionary(a => a.Id, a => a.Visibility);

    private static async Task SetVisibilityAsync(HttpClient client, long id, string visibility) =>
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Patch, $"/api/garmin/activities/{id}", new { visibility })).StatusCode);

    private async Task<bool> SharedWithOthersAsync(string userId, long activityId)
    {
        var shared = false;
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(async s =>
            shared = await s.ServiceProvider.GetRequiredService<GarminActivityStore>().SharedWithOthersAsync(userId, activityId, Token));
        return shared;
    }

    [Fact]
    public async Task Publish_all_needs_consent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await SyncedUserAsync(FakeActivity.New(Day));

        Assert.Equal(HttpStatusCode.Conflict, (await user.PostAsync(Path + "/publish-all")).StatusCode);
        Assert.All((await VisibilitiesAsync(user)).Values, v => Assert.Equal("private", v));
    }

    [Fact]
    public async Task Publish_all_skips_activities_hidden_by_hand()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var hidden = FakeActivity.New(Day);
        var (user, _) = await SyncedUserAsync(hidden, FakeActivity.New(Day.AddDays(-1)), FakeActivity.New(Day.AddDays(-2)));
        await SetVisibilityAsync(user, hidden.Id, "private");
        await PutAsync(user, true, "public");

        var response = await user.PostAsync(Path + "/publish-all");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(2, (await response.Content.ReadFromJsonAsync<PublishOut>(Token))!.Changed);
        var visibilities = await VisibilitiesAsync(user);
        Assert.Equal("private", visibilities[hidden.Id]);
        Assert.Equal(2, visibilities.Values.Count(v => v == "public"));
    }

    [Fact]
    public async Task Withdrawing_consent_keeps_each_choice_for_later()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var shown = FakeActivity.New(Day);
        var hidden = FakeActivity.New(Day.AddDays(-1));
        var (user, userId) = await SyncedUserAsync(shown, hidden);
        await PutAsync(user, true, "public");
        Assert.Equal(HttpStatusCode.OK, (await user.PostAsync(Path + "/publish-all")).StatusCode);
        await SetVisibilityAsync(user, hidden.Id, "private");
        Assert.True(await SharedWithOthersAsync(userId, shown.Id));

        await PutAsync(user, false, "public");
        Assert.False(await SharedWithOthersAsync(userId, shown.Id));
        Assert.False(await SharedWithOthersAsync(userId, hidden.Id));
        Assert.Equal("public", (await VisibilitiesAsync(user))[shown.Id]);

        await PutAsync(user, true, "public");
        Assert.True(await SharedWithOthersAsync(userId, shown.Id));
        Assert.False(await SharedWithOthersAsync(userId, hidden.Id));
    }

    [Theory]
    [InlineData("public", true, "1", true)]
    [InlineData("public", false, null, false)]
    [InlineData("public", true, "0", false)]
    [InlineData("private", true, "1", false)]
    public async Task Shared_with_others_follows_the_rule(string visibility, bool consent, string? version, bool expected)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = FakeActivity.New(Day);
        var (user, userId) = await SyncedUserAsync(ride);
        await SetVisibilityAsync(user, ride.Id, visibility);
        await PutAsync(user, consent, "public");
        if (consent && version is not null)
        {
            await SetVersionAsync(userId, version);
        }

        Assert.Equal(expected, await SharedWithOthersAsync(userId, ride.Id));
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
        await using var count = new NpgsqlCommand($"SELECT count(*) FROM {Sharing}", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }
}
