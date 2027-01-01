using System.Net;
using System.Net.Http.Json;

namespace Zonedose.Web.Tests;

/// <summary>Activities to compare one with: same sport, same route first, then similar distance.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSimilarTests(OrchardFixture orchard)
{
    private sealed record SimilarOut(long Id, string Sport, bool Same_route);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private async Task<(HttpClient Client, string Key)> ConnectedUserAsync()
    {
        var (client, _) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, key);
    }

    private async Task<(HttpClient Client, string Key)> SyncedUserAsync(params FakeActivity[] activities)
    {
        var (client, key) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(key, activities);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        return (client, key);
    }

    private static async Task<SimilarOut[]> SimilarAsync(HttpClient client, long id, string query = "") =>
        (await client.GetFromJsonAsync<SimilarOut[]>($"/api/garmin/activities/{id}/similar{query}", Token))!;

    [Fact]
    public async Task Same_route_comes_first_and_a_different_route_of_similar_distance_is_not_marked()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var reference = FakeActivity.New(Day).WithTrack(40);
        var elsewhere = FakeActivity.New(Day.AddDays(-1)).WithTrack(40, 45.50, 9.20);
        var sameRoute = FakeActivity.New(Day.AddDays(-7)).WithTrack(40);
        var (user, _) = await SyncedUserAsync(reference, elsewhere, sameRoute);

        var similar = await SimilarAsync(user, reference.Id);

        Assert.Equal([sameRoute.Id, elsewhere.Id], similar.Select(s => s.Id));
        Assert.Equal([true, false], similar.Select(s => s.Same_route));
        Assert.All(similar, s => Assert.Equal("running", s.Sport));
    }

    [Fact]
    public async Task A_parallel_track_is_the_same_route_within_150_metres_and_not_beyond()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var reference = FakeActivity.New(Day).WithTrack(40);
        var near = FakeActivity.New(Day.AddDays(-1)).WithTrack(40, 45.07 + 0.001, 7.68);     // about 111 m north
        var apart = FakeActivity.New(Day.AddDays(-2)).WithTrack(40, 45.07 + 0.0015, 7.68);   // about 167 m north
        var (user, _) = await SyncedUserAsync(reference, near, apart);

        var similar = await SimilarAsync(user, reference.Id);

        Assert.Equal([(near.Id, true), (apart.Id, false)], similar.Select(s => (s.Id, s.Same_route)));
    }

    [Fact]
    public async Task A_straight_route_on_the_other_side_of_the_road_is_the_same_route()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        // Due east: each bounding box is a line, and the two lines are about 20 m apart
        var reference = FakeActivity.New(Day).WithTrack(40, 45.07, 7.68, latitudeStep: 0);
        var otherSide = FakeActivity.New(Day.AddDays(-1)).WithTrack(40, 45.07 + 0.00018, 7.68, latitudeStep: 0);
        var (user, _) = await SyncedUserAsync(reference, otherSide);

        Assert.True(Assert.Single(await SimilarAsync(user, reference.Id)).Same_route);
    }

    [Fact]
    public async Task Only_the_same_sport_is_suggested()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var run = FakeActivity.New(Day);
        var otherRun = FakeActivity.New(Day.AddDays(-1));
        var ride = FakeActivity.New(Day.AddDays(-2)) with { Type = "road_biking" };
        var (user, _) = await SyncedUserAsync(run, otherRun, ride);

        Assert.Equal([otherRun.Id], (await SimilarAsync(user, run.Id)).Select(s => s.Id));
    }

    [Fact]
    public async Task Closer_distance_ranks_higher_without_tracks()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var reference = FakeActivity.New(Day) with { Indoor = true, Distance = 10_000 };
        var close = FakeActivity.New(Day.AddDays(-5)) with { Indoor = true, Distance = 9_800 };
        var far = FakeActivity.New(Day.AddDays(-1)) with { Indoor = true, Distance = 15_000 };
        var (user, _) = await SyncedUserAsync(reference, close, far);

        var similar = await SimilarAsync(user, reference.Id);

        Assert.Equal([close.Id, far.Id], similar.Select(s => s.Id));
        Assert.All(similar, s => Assert.False(s.Same_route));
    }

    [Fact]
    public async Task A_reference_without_distance_orders_by_recency()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var reference = FakeActivity.New(Day) with { Indoor = true, Distance = 0 };
        var older = FakeActivity.New(Day.AddDays(-5)) with { Indoor = true, Distance = 1 };
        var newer = FakeActivity.New(Day.AddDays(-1)) with { Indoor = true, Distance = 50_000 };
        var (user, _) = await SyncedUserAsync(reference, older, newer);

        Assert.Equal([newer.Id, older.Id], (await SimilarAsync(user, reference.Id)).Select(s => s.Id));
    }

    [Fact]
    public async Task Someone_else_s_activities_are_never_suggested_and_their_reference_is_not_found()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var aliceRun = FakeActivity.New(Day).WithTrack(40);
        var bobRun = FakeActivity.New(Day.AddDays(-1)).WithTrack(40);
        var (alice, _) = await SyncedUserAsync(aliceRun);
        var (bob, _) = await SyncedUserAsync(bobRun);

        Assert.Empty(await SimilarAsync(alice, aliceRun.Id));
        Assert.Equal(HttpStatusCode.NotFound, (await alice.GetAsync($"/api/garmin/activities/{bobRun.Id}/similar", Token)).StatusCode);
        Assert.Empty(await SimilarAsync(bob, bobRun.Id));
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync($"/api/garmin/activities/{aliceRun.Id}/similar", Token)).StatusCode);
    }

    [Fact]
    public async Task The_limit_is_checked()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var reference = FakeActivity.New(Day);
        var (user, _) = await SyncedUserAsync(reference, FakeActivity.New(Day.AddDays(-1)), FakeActivity.New(Day.AddDays(-2)));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync($"/api/garmin/activities/{reference.Id}/similar?limit=0", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync($"/api/garmin/activities/{reference.Id}/similar?limit=51", Token)).StatusCode);
        Assert.Single(await SimilarAsync(user, reference.Id, "?limit=1"));
    }
}
