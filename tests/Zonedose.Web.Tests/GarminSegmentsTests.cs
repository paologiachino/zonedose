using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Segments;

namespace Zonedose.Web.Tests;

/// <summary>Segments through the API: created from a stretch of a ride, with the passes of every past ride.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSegmentsTests(OrchardFixture orchard)
{
    private sealed record PassOut(long Activity_id, string? Activity_name, string? Activity_type, int Number, DateTimeOffset Start_time,
        double Seconds, double Moving_s, double Distance_m, double Average_speed_mps, double? Average_power_w, int Rank, double Behind_s);

    private sealed record SegmentOut(long Id, string Sport, string Kind, string Status, string Name, double Length_m, double? Gain_m,
        double? Loss_m, double? Average_grade, bool Complete, int Passes, double? Best_s, DateTimeOffset? Last_pass_at,
        double[][]? Coordinates, double[]? Distance_m, double?[]? Altitude_m, PassOut[]? Ranking);

    private sealed record ActivityPassOut(long Segment_id, string Name, string Sport, string Kind, double Length_m, double? Average_grade,
        int Number, DateTimeOffset Start_time, double Seconds, double Moving_s, double Average_speed_mps, double? Average_power_w,
        int Rank, int Of, double Behind_s);

    private const string Path = "/api/garmin/segments";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private async Task<(HttpClient Client, string UserId, string Key)> RiderAsync(params FakeActivity[] rides)
    {
        var (client, userId) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, rides);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        return (client, userId, key);
    }

    /// <summary>About 800 m, a point every 13.6 m and 5 seconds.</summary>
    private static FakeActivity Ride(int daysAgo = 0, string type = "road_biking") =>
        (FakeActivity.New(Day.AddDays(-daysAgo), $"Synthetic {type}") with { Type = type }).WithTrack(60);

    /// <summary>The same road, 4 seconds between points instead of 5.</summary>
    private static FakeActivity Faster(FakeActivity ride) => ride with
    {
        Track = [.. ride.Track.Select((p, i) => p with { Time = new DateTimeOffset(ride.StartUtc).AddSeconds(i * 4) })],
    };

    private static Task<HttpResponseMessage> CreateAsync(HttpClient client, long activityId, int? from = 10, int? to = 40, string? name = "Synthetic stretch") =>
        client.PostAsync(Path, new { activity_id = activityId, from, to, name });

    private static async Task<SegmentOut> CreatedAsync(HttpClient client, long activityId)
    {
        var response = await CreateAsync(client, activityId);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SegmentOut>(Token))!;
    }

    [Fact]
    public async Task A_new_segment_comes_with_the_passes_of_past_rides()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var slow = Ride();
        var fast = Faster(Ride(1));
        var run = Ride(2, "running");
        var back = (FakeActivity.New(Day.AddDays(-3)) with { Type = "road_biking" }).WithTrack(60, 45.07 + 59 * 0.0001, 7.68 + 59 * 0.0001, step: -0.0001);
        var (user, _, _) = await RiderAsync(slow, fast, run, back);

        var response = await CreateAsync(user, slow.Id, name: "  Synthetic stretch ");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var segment = (await response.Content.ReadFromJsonAsync<SegmentOut>(Token))!;
        Assert.Equal($"{Path}/{segment.Id}", response.Headers.Location?.ToString());
        Assert.Equal(("cycling", "custom", "confirmed", "Synthetic stretch"), (segment.Sport, segment.Kind, segment.Status, segment.Name));
        Assert.True(segment.Complete);
        Assert.Equal(408, segment.Length_m, 5.0);
        Assert.Equal(30, segment.Gain_m!.Value, 2.0);
        Assert.Equal(100 * 30 / 408.0, segment.Average_grade!.Value, 0.1);
        Assert.Equal((31, 31, 31), (segment.Coordinates!.Length, segment.Distance_m!.Length, segment.Altitude_m!.Length));
        Assert.Equal([fast.Id, slow.Id], segment.Ranking!.Select(p => p.Activity_id));
        Assert.Equal([1, 2], segment.Ranking!.Select(p => p.Rank));
        Assert.Equal(120, segment.Ranking![0].Seconds, 1.0);
        Assert.Equal(30, segment.Ranking[1].Behind_s, 1.0);
        Assert.Equal(("Synthetic road_biking", "road_biking"), (segment.Ranking[0].Activity_name, segment.Ranking[0].Activity_type));
        Assert.Equal(2, segment.Passes);
        Assert.Equal(segment.Ranking[0].Seconds, segment.Best_s);
        Assert.Equal(segment.Ranking[1].Start_time, segment.Last_pass_at);

        var read = (await user.GetFromJsonAsync<SegmentOut>($"{Path}/{segment.Id}", Token))!;
        Assert.Equal(segment.Ranking, read.Ranking);
    }

    [Fact]
    public async Task The_answer_never_mentions_heart_rate()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, _, _) = await RiderAsync(ride);

        var created = await (await CreateAsync(user, ride.Id)).Content.ReadAsStringAsync(Token);
        Assert.Contains("\"ranking\":[{", created);
        foreach (var json in new[] { created, await user.GetStringAsync(Path, Token) })
        {
            Assert.DoesNotContain("heart", json, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("hr\"", json, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Theory]
    [InlineData(10, 20, "Too short")]
    [InlineData(-1, 40, "Starts before the track")]
    [InlineData(40, 10, "Back to front")]
    [InlineData(10, 60, "Ends after the track")]
    [InlineData(null, 40, "No start")]
    [InlineData(10, null, "No end")]
    [InlineData(10, 40, null)]
    [InlineData(10, 40, "   ")]
    [InlineData(10, 40, "101")]
    public async Task A_bad_stretch_is_refused(int? from, int? to, string? name)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, _, _) = await RiderAsync(ride);

        var response = await CreateAsync(user, ride.Id, from, to, name == "101" ? new string('a', 101) : name);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Empty((await user.GetFromJsonAsync<SegmentOut[]>(Path, Token))!);
    }

    [Fact]
    public async Task A_sport_without_segments_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var run = Ride(type: "running");
        var (user, _, _) = await RiderAsync(run);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await CreateAsync(user, run.Id)).StatusCode);
    }

    [Fact]
    public async Task Without_the_activity_or_its_track_there_is_nothing_to_cut()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var indoor = FakeActivity.New(Day) with { Type = "road_biking", Indoor = true };
        var (user, _, _) = await RiderAsync(indoor);
        var (other, _) = await orchard.ActiveUserAsync();
        var ride = Ride();
        await RiderAsync(ride);

        Assert.Equal(HttpStatusCode.NotFound, (await CreateAsync(user, indoor.Id)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await CreateAsync(other, ride.Id)).StatusCode);
    }

    [Fact]
    public async Task The_segments_of_others_are_not_found()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (owner, _, _) = await RiderAsync(ride);
        var segment = await CreatedAsync(owner, ride.Id);
        var (other, _) = await orchard.ActiveUserAsync();
        var path = $"{Path}/{segment.Id}";

        Assert.Empty((await other.GetFromJsonAsync<SegmentOut[]>(Path, Token))!);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.SendApiAsync(HttpMethod.Patch, path, new { name = "Mine" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.SendApiAsync(HttpMethod.Delete, path)).StatusCode);
        Assert.Equal("Synthetic stretch", Assert.Single((await owner.GetFromJsonAsync<SegmentOut[]>(Path, Token))!).Name);
    }

    [Fact]
    public async Task A_segment_is_renamed_and_deleted()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, _, _) = await RiderAsync(ride);
        var path = $"{Path}/{(await CreatedAsync(user, ride.Id)).Id}";

        var renamed = await user.SendApiAsync(HttpMethod.Patch, path, new { name = " Renamed stretch " });
        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        Assert.Equal("Renamed stretch", (await renamed.Content.ReadFromJsonAsync<SegmentOut>(Token))!.Name);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.SendApiAsync(HttpMethod.Patch, path, new { name = " " })).StatusCode);
        Assert.Equal("Renamed stretch", (await user.GetFromJsonAsync<SegmentOut>(path, Token))!.Name);

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, path)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync(path, Token)).StatusCode);
        Assert.Empty((await user.GetFromJsonAsync<SegmentOut[]>(Path, Token))!);
    }

    private static Task<HttpResponseMessage> MoveAsync(HttpClient client, long segmentId, long activityId, int? from, int? to) =>
        client.SendApiAsync(HttpMethod.Put, $"{Path}/{segmentId}/line", new { activity_id = activityId, from, to });

    [Fact]
    public async Task A_later_start_finds_the_ride_that_came_from_another_road()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        // Joins the road at its 14th point, from one some 80 m beside it
        var joining = Ride(1);
        joining = joining with { Track = [.. joining.Track.Select((p, i) => i < 14 ? p with { Longitude = p.Longitude + 0.001 } : p)] };
        var (user, _, _) = await RiderAsync(ride, joining);
        var segment = await CreatedAsync(user, ride.Id);
        Assert.Equal([ride.Id], segment.Ranking!.Select(p => p.Activity_id));

        var response = await MoveAsync(user, segment.Id, ride.Id, 16, 42);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var moved = (await response.Content.ReadFromJsonAsync<SegmentOut>(Token))!;
        Assert.Equal((segment.Id, segment.Name, segment.Kind, "confirmed"), (moved.Id, moved.Name, moved.Kind, moved.Status));
        Assert.Equal(27, moved.Coordinates!.Length);
        Assert.Equal(26 * 13.6, moved.Length_m, 1.0);
        Assert.Equal(26, moved.Gain_m!.Value, 2.0);
        Assert.True(moved.Complete);
        Assert.Equal([ride.Id, joining.Id], moved.Ranking!.Select(p => p.Activity_id).Order());
        Assert.Equal(moved.Length_m, Assert.Single((await user.GetFromJsonAsync<SegmentOut[]>(Path, Token))!).Length_m);
    }

    [Fact]
    public async Task A_bad_new_line_leaves_the_segment_as_it_was()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (ride, hike) = (Ride(), Ride(1, "hiking"));
        var (user, _, _) = await RiderAsync(ride, hike);
        var segment = await CreatedAsync(user, ride.Id);
        var (other, _) = await orchard.ActiveUserAsync();

        foreach (var (activity, from, to) in new (long, int?, int?)[]
            { (ride.Id, 10, 20), (ride.Id, 40, 10), (ride.Id, 10, 60), (ride.Id, null, 40), (hike.Id, 10, 40) })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await MoveAsync(user, segment.Id, activity, from, to)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.NotFound, (await MoveAsync(user, segment.Id, 1, 10, 40)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await MoveAsync(user, segment.Id + 1_000_000, ride.Id, 10, 40)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await MoveAsync(other, segment.Id, ride.Id, 10, 40)).StatusCode);

        var read = (await user.GetFromJsonAsync<SegmentOut>($"{Path}/{segment.Id}", Token))!;
        Assert.Equal(segment.Length_m, read.Length_m);
        Assert.Equal(segment.Ranking, read.Ranking);
    }

    [Fact]
    public async Task The_list_is_filtered_by_sport()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (ride, hike) = (Ride(), Ride(1, "hiking"));
        var (user, _, _) = await RiderAsync(ride, hike);
        await CreatedAsync(user, ride.Id);
        var walked = await CreatedAsync(user, hike.Id);

        Assert.Equal(2, (await user.GetFromJsonAsync<SegmentOut[]>(Path, Token))!.Length);
        Assert.Equal(walked.Id, Assert.Single((await user.GetFromJsonAsync<SegmentOut[]>(Path + "?sport=hiking", Token))!).Id);
        Assert.Equal(1, walked.Passes);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync(Path + "?sport=running", Token)).StatusCode);
    }

    [Fact]
    public async Task The_list_has_each_line_without_the_points_that_do_not_bend_it()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        // A corner in the middle of an otherwise straight road
        var corner = ride.Track[25];
        ride = ride with
        {
            Track = [.. ride.Track.Select((p, i) => i <= 25 ? p : p with { Latitude = corner.Latitude - ((i - 25) * 0.0001) })],
        };
        var (user, _, _) = await RiderAsync(ride);
        var created = await CreatedAsync(user, ride.Id);

        var listed = Assert.Single((await user.GetFromJsonAsync<SegmentOut[]>(Path, Token))!);

        Assert.Equal(31, created.Coordinates!.Length);
        Assert.Equal(3, listed.Coordinates!.Length);
        foreach (var (full, simple) in new[] { (0, 0), (15, 1), (30, 2) })
        {
            Assert.Equal(created.Coordinates[full][0], listed.Coordinates[simple][0], 0.00002);
            Assert.Equal(created.Coordinates[full][1], listed.Coordinates[simple][1], 0.00002);
        }
    }

    [Fact]
    public async Task Signed_out_and_pending_people_are_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        foreach (var (client, status) in new[] { (anonymous, HttpStatusCode.Unauthorized), (pending, HttpStatusCode.Forbidden) })
        {
            Assert.Equal(status, (await client.GetAsync(Path, Token)).StatusCode);
            Assert.Equal(status, (await CreateAsync(client, 1)).StatusCode);
            Assert.Equal(status, (await client.GetAsync(Path + "/1", Token)).StatusCode);
            Assert.Equal(status, (await client.SendApiAsync(HttpMethod.Patch, Path + "/1", new { name = "a" })).StatusCode);
            Assert.Equal(status, (await MoveAsync(client, 1, 1, 10, 40)).StatusCode);
            Assert.Equal(status, (await client.SendApiAsync(HttpMethod.Delete, Path + "/1")).StatusCode);
        }
    }

    [Fact]
    public async Task A_segment_with_too_many_past_rides_says_it_is_not_complete()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (user, userId, _) = await RiderAsync(ride, Ride(1));
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(async s =>
        {
            var store = s.ServiceProvider.GetRequiredService<GarminSegmentStore>();
            var examiner = s.ServiceProvider.GetRequiredService<SegmentExaminer>();
            var tracks = s.ServiceProvider.GetRequiredService<Zonedose.Garmin.Tracks.GarminTrackStore>();
            var line = SegmentGeometry.Cut((await tracks.GetAsync(userId, ride.Id, Token))!, 10, 40);
            var id = await store.AddAsync(userId, new NewSegment("cycling", "custom", "Synthetic", "confirmed", line, null, null, null), DateTimeOffset.UtcNow, Token);
            var shape = new SegmentShape(id, "cycling", line);

            await examiner.ExamineSegmentAsync(userId, shape, maxActivities: 1, Token);
            var partial = (await user.GetFromJsonAsync<SegmentOut>($"{Path}/{id}", Token))!;
            Assert.Equal((false, 1), (partial.Complete, partial.Passes));

            await examiner.ExamineSegmentAsync(userId, shape, maxActivities: null, Token);
            var whole = (await user.GetFromJsonAsync<SegmentOut>($"{Path}/{id}", Token))!;
            Assert.Equal((true, 2), (whole.Complete, whole.Passes));
        });
    }

    private static string Of(long activityId) => $"/api/garmin/activities/{activityId}/segments";

    [Fact]
    public async Task An_activity_lists_its_passes_with_their_rank()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var slow = Ride();
        var (user, _, _) = await RiderAsync(slow, Faster(Ride(1)));
        var later = (await (await CreateAsync(user, slow.Id, 35, 59, "Second stretch")).Content.ReadFromJsonAsync<SegmentOut>(Token))!;
        var earlier = await CreatedAsync(user, slow.Id);

        var passes = (await user.GetFromJsonAsync<ActivityPassOut[]>(Of(slow.Id), Token))!;

        // In the order they were covered, not created
        Assert.Equal([earlier.Id, later.Id], passes.Select(p => p.Segment_id));
        var pass = passes[0];
        Assert.Equal(("Synthetic stretch", "cycling", "custom", 1), (pass.Name, pass.Sport, pass.Kind, pass.Number));
        Assert.Equal(earlier.Length_m, pass.Length_m);
        Assert.Equal(earlier.Average_grade, pass.Average_grade);
        Assert.Equal((2, 2), (pass.Rank, pass.Of));
        Assert.Equal(150, pass.Seconds, 1.0);
        Assert.Equal(30, pass.Behind_s, 1.0);
    }

    [Fact]
    public async Task An_activity_without_passes_gives_an_empty_list()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var run = Ride(type: "running");
        var (user, _, _) = await RiderAsync(run);
        Assert.Equal("[]", await user.GetStringAsync(Of(run.Id), Token));
    }

    [Fact]
    public async Task The_passes_of_someone_elses_activity_are_not_found()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (owner, _, _) = await RiderAsync(ride);
        await CreatedAsync(owner, ride.Id);
        var (other, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(Of(ride.Id), Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await orchard.ClientFor(OrchardFixture.SiteHost).GetAsync(Of(ride.Id), Token)).StatusCode);
    }
}
