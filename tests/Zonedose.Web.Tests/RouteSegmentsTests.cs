using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Segments;

namespace Zonedose.Web.Tests;

/// <summary>The person's segments on a planned route, through the API.</summary>
[Collection(OrchardCollection.Name)]
public sealed class RouteSegmentsTests(OrchardFixture orchard)
{
    private sealed record OnRoute(long Id, string Name, string Kind, double Length_m, double? Average_grade, int Passes, double? Best_s,
        double From_m, double To_m, int From, int To);

    private sealed record RouteOut(long Id, double Length_m, double[][] Coordinates, double[] Distance_m, OnRoute[] Segments);

    private sealed record SegmentOut(long Id, string Status, string Kind, double Length_m, double? Average_grade, int Passes, double? Best_s);

    private const string Segments = "/api/garmin/segments";
    private const string Routes = "/api/routes";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    /// <summary>About 800 m to the north-east, a point every 13.6 m.</summary>
    private static FakeActivity Ride(int daysAgo = 0) =>
        (FakeActivity.New(Day.AddDays(-daysAgo)) with { Type = "road_biking" }).WithTrack(60);

    private async Task<HttpClient> RiderAsync(params FakeActivity[] rides)
    {
        var (client, _) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, rides);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        return client;
    }

    private static async Task<SegmentOut> SegmentAsync(HttpClient client, FakeActivity ride, int from, int to, string name)
    {
        var response = await client.PostAsync(Segments, new { activity_id = ride.Id, from, to, name });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SegmentOut>(Token))!;
    }

    /// <summary>
    /// A route on the road of the rides, starting some 1.1 km before them and ending as far
    /// after, drawn with a few points only. The one in the middle can be some metres aside.
    /// </summary>
    private static async Task<RouteOut> RouteAsync(HttpClient client, bool back = false, string sport = "cycling", double aside = 0, string? type = null)
    {
        double[] steps = [-100, 30, 160];
        // One metre to the right of a road that goes 11.1 m north for every 7.9 m east
        var (south, east) = (0.0000052, 0.0000104);
        var points = string.Concat((back ? steps.Reverse() : steps).Select(i => string.Create(CultureInfo.InvariantCulture,
            $"<trkpt lat=\"{45.07 + i * 0.0001 - (i == 30 ? aside * south : 0)}\" lon=\"{7.68 + i * 0.0001 + (i == 30 ? aside * east : 0)}\"/>")));
        var response = await client.PostAsync(Routes, new { gpx = $"<gpx><trk><trkseg>{points}</trkseg></trk></gpx>", sport, type });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<RouteOut>(Token))!;
    }

    private static async Task<RouteOut> ReadAsync(HttpClient client, long id) => (await client.GetFromJsonAsync<RouteOut>($"{Routes}/{id}", Token))!;

    [Fact]
    public async Task The_segments_on_a_route_are_listed_in_the_order_met()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var user = await RiderAsync(ride, Ride(1));
        // The later one on the road is created first
        var second = await SegmentAsync(user, ride, 32, 57, "Second");
        var first = await SegmentAsync(user, ride, 2, 28, "First");

        var created = await RouteAsync(user);
        var route = await ReadAsync(user, created.Id);

        Assert.Equal(created.Segments, route.Segments);
        Assert.Equal([first.Id, second.Id], route.Segments.Select(s => s.Id));
        var found = route.Segments[0];
        Assert.Equal(("First", first.Kind, first.Length_m, first.Average_grade), (found.Name, found.Kind, found.Length_m, found.Average_grade));
        Assert.Equal((2, first.Best_s), (found.Passes, found.Best_s));
        Assert.NotNull(found.Best_s);
        // 102 steps of 13.6 m from the start of the route
        Assert.Equal(102 * 13.6, found.From_m, 25.0);
        Assert.Equal(found.Length_m, found.To_m - found.From_m, 25.0);
        Assert.Equal((0, 1), (found.From, found.To));
        Assert.Equal((1, 2), (route.Segments[1].From, route.Segments[1].To));
    }

    [Fact]
    public async Task A_route_the_other_way_has_none()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var user = await RiderAsync(ride);
        await SegmentAsync(user, ride, 10, 40, "One way");

        Assert.Empty((await RouteAsync(user, back: true)).Segments);
        Assert.Single((await RouteAsync(user)).Segments);
    }

    [Theory]
    [InlineData("road_biking", 1)]
    [InlineData("gravel_cycling", 1)]
    [InlineData("mountain_biking", 1)]
    // Rides with a motor do not count for the segments either
    [InlineData("e_bike_fitness", 0)]
    public async Task Every_ride_without_a_motor_has_the_segments_of_cycling(string type, int found)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var user = await RiderAsync(ride);
        await SegmentAsync(user, ride, 10, 40, "Any bike");

        Assert.Equal(found, (await RouteAsync(user, type: type)).Segments.Length);
    }

    [Theory]
    [InlineData(30, 1)]
    [InlineData(45, 0)]
    public async Task A_drawn_line_may_leave_the_road_a_little_more_than_a_recording(double aside, int found)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var user = await RiderAsync(ride);
        await SegmentAsync(user, ride, 10, 50, "Cut bend");

        Assert.Equal(found, (await RouteAsync(user, aside: aside)).Segments.Length);
    }

    [Fact]
    public async Task Proposals_are_left_out_until_they_are_confirmed()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var user = await RiderAsync(Ride(), Ride(1));
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s => s.ServiceProvider.GetRequiredService<GarminSegmentCatchUp>().RunAsync(Token));
        var proposal = Assert.Single((await user.GetFromJsonAsync<SegmentOut[]>($"{Segments}?status=proposed", Token))!);

        var route = await RouteAsync(user);
        Assert.Empty(route.Segments);

        var answer = await user.SendApiAsync(HttpMethod.Patch, $"{Segments}/{proposal.Id}", new { status = "confirmed", name = "Climb" });
        Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
        Assert.Equal(proposal.Id, Assert.Single((await ReadAsync(user, route.Id)).Segments).Id);
    }

    [Fact]
    public async Task The_segments_of_another_person_are_never_listed()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var alice = await RiderAsync(ride);
        await SegmentAsync(alice, ride, 10, 40, "Of Alice");
        var (bob, _) = await orchard.ActiveUserAsync();

        Assert.Empty((await RouteAsync(bob)).Segments);
    }

    [Fact]
    public async Task The_segments_follow_the_sport_of_the_route()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var user = await RiderAsync(ride);
        await SegmentAsync(user, ride, 10, 40, "On the bike");
        var route = await RouteAsync(user, sport: "other");
        Assert.Empty(route.Segments);

        foreach (var (sport, count) in new[] { ("cycling", 1), ("hiking", 0), ("other", 0), ("cycling", 1) })
        {
            Assert.Equal(HttpStatusCode.OK, (await user.SendApiAsync(HttpMethod.Patch, $"{Routes}/{route.Id}", new { sport })).StatusCode);
            Assert.Equal(count, (await ReadAsync(user, route.Id)).Segments.Length);
        }
    }

    [Fact]
    public async Task Segments_made_or_deleted_after_the_import_count_too()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var user = await RiderAsync(ride);
        var route = await RouteAsync(user);
        Assert.Empty(route.Segments);

        var segment = await SegmentAsync(user, ride, 10, 40, "Later");
        Assert.Single((await ReadAsync(user, route.Id)).Segments);

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, $"{Segments}/{segment.Id}")).StatusCode);
        Assert.Empty((await ReadAsync(user, route.Id)).Segments);
    }
}
