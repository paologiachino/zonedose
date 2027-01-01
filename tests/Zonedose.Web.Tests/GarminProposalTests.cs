using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Segments;

namespace Zonedose.Web.Tests;

/// <summary>Segments proposed by the hourly task, and what the person answers.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminProposalTests(OrchardFixture orchard)
{
    private sealed record SegmentOut(long Id, string Sport, string Kind, string Status, string Name, double Length_m, double? Average_grade, int Passes, double[][]? Coordinates);

    private sealed record PassOut(long Segment_id);

    private const string Path = "/api/garmin/segments";
    private const string Proposed = Path + "?status=proposed";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private async Task LookAsync()
    {
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s => s.ServiceProvider.GetRequiredService<GarminSegmentCatchUp>().RunAsync(Token));
    }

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

    /// <summary>800 m at 7%: a climb. Each <paramref name="place"/> is a valley of its own.</summary>
    private static FakeActivity Climb(int daysAgo, string type = "road_biking", int place = 0) =>
        (FakeActivity.New(Day.AddDays(-daysAgo)) with { Type = type }).WithTrack(60, 45.07 + place * 0.1, 7.68);

    /// <summary>2.7 km with no climbing.</summary>
    private static FakeActivity Flat(int daysAgo)
    {
        var ride = (FakeActivity.New(Day.AddDays(-daysAgo)) with { Type = "road_biking" }).WithTrack(200);
        return ride with { Track = [.. ride.Track.Select(p => p with { Altitude = 240 })] };
    }

    private static async Task<SegmentOut[]> ListAsync(HttpClient client, string path = Proposed) =>
        (await client.GetFromJsonAsync<SegmentOut[]>(path, Token))!;

    private static Task<HttpResponseMessage> AnswerAsync(HttpClient client, long id, object body) =>
        client.SendApiAsync(HttpMethod.Patch, $"{Path}/{id}", body);

    private async Task<int> SqlAsync(string sql, string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(sql.Replace("garmin_", $"{orchard.ZonedoseTablePrefix}_zonedose_garmin_", StringComparison.Ordinal), conn);
        cmd.Parameters.AddWithValue(userId);
        return await cmd.ExecuteNonQueryAsync(Token);
    }

    [Fact]
    public async Task A_climb_ridden_twice_is_proposed()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Climb(0);
        var (user, _, _) = await RiderAsync(ride, Climb(1));
        // The sync a person waits for does not look for proposals
        Assert.Empty(await ListAsync(user));

        await LookAsync();

        var climb = Assert.Single(await ListAsync(user));
        Assert.Equal(("cycling", "climb", "proposed", "", 2), (climb.Sport, climb.Kind, climb.Status, climb.Name, climb.Passes));
        Assert.Equal(800, climb.Length_m, 40.0);
        Assert.InRange(climb.Coordinates!.Length, 2, 59);
        Assert.Equal(7.35, climb.Average_grade!.Value, 0.3);
        // Until it is confirmed it is nowhere else, but it can be opened
        Assert.Empty(await ListAsync(user, Path));
        Assert.Empty((await user.GetFromJsonAsync<PassOut[]>($"/api/garmin/activities/{ride.Id}/segments", Token))!);
        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync($"{Path}/{climb.Id}", Token)).StatusCode);

        await LookAsync();
        Assert.Equal(climb.Id, Assert.Single(await ListAsync(user)).Id);
    }

    [Fact]
    public async Task A_recording_that_never_moved_does_not_stop_the_others()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var still = Climb(2) with { Distance = 0 };
        still = still with { Track = [.. still.Track.Select(p => p with { Latitude = 45.07, Longitude = 7.68, Distance = 0 })] };
        var (user, _, _) = await RiderAsync(Climb(0), Climb(1), still);
        await LookAsync();
        Assert.Single(await ListAsync(user));
    }

    [Fact]
    public async Task Once_or_in_two_sports_is_not_enough()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, _) = await RiderAsync(Climb(0), Climb(1, "hiking"));
        var (other, _, _) = await RiderAsync(Climb(0));
        await LookAsync();
        Assert.Empty(await ListAsync(user));
        Assert.Empty(await ListAsync(other));
    }

    [Fact]
    public async Task A_flat_is_proposed_at_the_third_ride()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await RiderAsync(Flat(5), Flat(4));
        await LookAsync();
        Assert.Empty(await ListAsync(user));

        orchard.Garmin.AddActivities(key, Flat(0));
        await SyncAsync(user);
        await LookAsync();

        var flat = Assert.Single(await ListAsync(user));
        Assert.Equal(("flat", 3), (flat.Kind, flat.Passes));
        Assert.Equal(2700, flat.Length_m, 100.0);
    }

    [Fact]
    public async Task A_confirmed_proposal_is_a_segment()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Climb(0);
        var (user, _, _) = await RiderAsync(ride, Climb(1));
        await LookAsync();
        var id = Assert.Single(await ListAsync(user)).Id;
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await AnswerAsync(user, id, new { status = "confirmed" })).StatusCode);

        var response = await AnswerAsync(user, id, new { status = "confirmed", name = " Synthetic climb " });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var confirmed = (await response.Content.ReadFromJsonAsync<SegmentOut>(Token))!;
        Assert.Equal(("confirmed", "Synthetic climb", 2), (confirmed.Status, confirmed.Name, confirmed.Passes));
        // The answer has no line: the page already has the proposal's
        Assert.Equal(confirmed, Assert.Single(await ListAsync(user, Path)) with { Coordinates = null });
        Assert.Empty(await ListAsync(user));
        Assert.Equal(id, Assert.Single((await user.GetFromJsonAsync<PassOut[]>($"/api/garmin/activities/{ride.Id}/segments", Token))!).Segment_id);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task What_was_refused_does_not_come_back(bool confirmedFirst)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, key) = await RiderAsync(Climb(3), Climb(2));
        await LookAsync();
        var id = Assert.Single(await ListAsync(user)).Id;

        if (confirmedFirst)
        {
            Assert.Equal(HttpStatusCode.OK, (await AnswerAsync(user, id, new { status = "confirmed", name = "Synthetic" })).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, $"{Path}/{id}")).StatusCode);
        }
        else
        {
            Assert.Equal(HttpStatusCode.NoContent, (await AnswerAsync(user, id, new { status = "dismissed" })).StatusCode);
        }

        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"{Path}/{id}", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await AnswerAsync(user, id, new { name = "Again" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, $"{Path}/{id}")).StatusCode);
        Assert.Equal(0, await SqlAsync("DELETE FROM \"garmin_segment_passes\" WHERE user_id = $1", userId));
        // Neither with another ride nor with other thresholds
        orchard.Garmin.AddActivities(key, Climb(0));
        await SyncAsync(user);
        await SqlAsync("UPDATE \"garmin_activities\" SET proposals_seen = NULL WHERE user_id = $1", userId);
        await LookAsync();
        Assert.Empty(await ListAsync(user));
        Assert.Empty(await ListAsync(user, Path));
    }

    [Fact]
    public async Task New_thresholds_replace_the_unanswered_proposals_only()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, userId, _) = await RiderAsync(Climb(0), Climb(1), Climb(2, place: 1), Climb(3, place: 1));
        await LookAsync();
        var proposals = await ListAsync(user);
        Assert.Equal(2, proposals.Length);
        Assert.Equal(HttpStatusCode.OK, (await AnswerAsync(user, proposals[0].Id, new { status = "confirmed", name = "Kept" })).StatusCode);

        await SqlAsync("UPDATE \"garmin_segments\" SET proposal_rules = 0 WHERE user_id = $1", userId);
        await SqlAsync("UPDATE \"garmin_activities\" SET proposals_seen = '0' || proposals_seen WHERE user_id = $1", userId);
        await LookAsync();

        Assert.Equal(proposals[0].Id, Assert.Single(await ListAsync(user, Path)).Id);
        Assert.NotEqual(proposals[1].Id, Assert.Single(await ListAsync(user)).Id);
    }

    [Fact]
    public async Task Nobody_answers_for_someone_else()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (owner, _, _) = await RiderAsync(Climb(0), Climb(1));
        var (other, _, _) = await RiderAsync(Climb(0, place: 1));
        await LookAsync();
        var id = Assert.Single(await ListAsync(owner)).Id;

        Assert.Empty(await ListAsync(other));
        Assert.Equal(HttpStatusCode.NotFound, (await AnswerAsync(other, id, new { status = "dismissed" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await AnswerAsync(other, id, new { status = "confirmed", name = "Mine" })).StatusCode);
        Assert.Single(await ListAsync(owner));
    }

    [Fact]
    public async Task A_segment_made_by_hand_takes_the_place_of_its_proposal()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Climb(1);
        var (user, _, key) = await RiderAsync(ride, Climb(2));
        await LookAsync();
        Assert.Single(await ListAsync(user));

        // A short part of it is another segment, most of it is the same
        Assert.Equal(HttpStatusCode.Created, (await user.PostAsync(Path, new { activity_id = ride.Id, from = 0, to = 25, name = "Ramp" })).StatusCode);
        Assert.Single(await ListAsync(user));
        Assert.Equal(HttpStatusCode.Created, (await user.PostAsync(Path, new { activity_id = ride.Id, from = 2, to = 57, name = "By hand" })).StatusCode);
        Assert.Empty(await ListAsync(user));

        orchard.Garmin.AddActivities(key, Climb(0));
        await SyncAsync(user);
        await LookAsync();
        Assert.Empty(await ListAsync(user));
    }

    [Fact]
    public async Task Five_are_shown_most_ridden_first()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        FakeActivity[] rides = [.. Enumerable.Range(0, 12).Select(i => Climb(i, place: i / 2)), Climb(20, place: 4)];
        var (user, _, _) = await RiderAsync(rides);
        await SyncAsync(user);
        await LookAsync();

        var shown = await ListAsync(user);
        Assert.Equal([3, 2, 2, 2, 2], shown.Select(s => s.Passes));
        Assert.Equal(HttpStatusCode.NoContent, (await AnswerAsync(user, shown[0].Id, new { status = "dismissed" })).StatusCode);
        Assert.Equal(5, (await ListAsync(user)).Length);
    }

    [Fact]
    public async Task A_request_that_makes_no_sense_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Climb(0);
        var (user, _, _) = await RiderAsync(ride, Climb(1));
        await LookAsync();
        var id = Assert.Single(await ListAsync(user)).Id;

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync(Path + "?status=dismissed", Token)).StatusCode);
        foreach (var body in new object[] { new { }, new { status = "proposed" }, new { status = "confirmed", name = " " }, new { status = "dismissed", name = " " } })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await AnswerAsync(user, id, body)).StatusCode);
        }
        Assert.Equal("proposed", Assert.Single(await ListAsync(user)).Status);

        // Only a proposal can be dismissed: a segment is deleted
        Assert.Equal(HttpStatusCode.OK, (await AnswerAsync(user, id, new { status = "confirmed", name = "Synthetic" })).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await AnswerAsync(user, id, new { status = "dismissed" })).StatusCode);
        Assert.Single(await ListAsync(user, Path));
    }
}
