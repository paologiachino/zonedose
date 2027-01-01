using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using OrchardCore.Environment.Shell;
using Zonedose.Routes;
using Zonedose.Routes.Planning;

namespace Zonedose.Web.Tests;

/// <summary>The way between two points of a drawing, through the API, with a fake routing engine.</summary>
[Collection(OrchardCollection.Name)]
public sealed class RouteLegsTests(OrchardFixture orchard) : IDisposable
{
    private static readonly double[] Start = [7.32, 45.737];
    private static readonly double[] End = [7.314, 45.687];

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    public void Dispose()
    {
        orchard.Routing.Answer = null;
        orchard.Routing.Requests.Clear();
    }

    private static Task<HttpResponseMessage> AskAsync(
        HttpClient client, double[]? from = null, double[]? to = null, string? sport = "cycling", string? type = "road_biking") =>
        client.PostAsync("/api/routes/legs", new { from = from ?? Start, to = to ?? End, sport, type });

    [Theory]
    [InlineData("cycling", null, "trekking")]
    [InlineData("cycling", "", "trekking")]
    [InlineData("cycling", "e_bike_fitness", "trekking")]
    [InlineData("cycling", "road_biking", "fastbike")]
    [InlineData("cycling", "gravel_cycling", "gravel")]
    [InlineData("cycling", "mountain_biking", "mtb")]
    [InlineData("hiking", null, "hiking-mountain")]
    [InlineData("cross_country_skiing", "skate_skiing", "hiking-mountain")]
    [InlineData("other", "trail_running", "hiking-mountain")]
    public void Each_type_has_its_profile(string sport, string? type, string profile) =>
        Assert.Equal(profile, RoutingProfiles.Of(sport, type));

    [Fact]
    public void Every_ride_without_a_profile_of_its_own_is_deliberate() =>
        Assert.Equal(["e_bike_fitness"], RouteSports.TypesOf("cycling").Where(type => RoutingProfiles.Of("cycling", type) == "trekking"));

    [Fact]
    public async Task A_leg_follows_the_engine()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await AskAsync(user);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var leg = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal("[[7.32,45.737],[7.317,45.71],[7.314,45.687]]", leg.GetProperty("coordinates").GetRawText());
        Assert.Equal("[581.25,900,null]", leg.GetProperty("altitude_m").GetRawText());
    }

    [Fact]
    public async Task The_points_are_only_in_the_body()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        // The smallest numbers are not written with an exponent, which the engine does not know
        Assert.Equal(HttpStatusCode.OK, (await AskAsync(user, to: [0.0000001, 45.7], from: [0.5, 45.7])).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await AskAsync(user)).StatusCode);

        var requests = orchard.Routing.Requests.ToArray();
        Assert.StartsWith("lonlats=0.500000,45.700000|0.000000,45.700000&", requests[0].Body, StringComparison.Ordinal);
        Assert.Equal(("POST", "http://routing.test/brouter"), (requests[1].Method, requests[1].Url));
        Assert.Equal("lonlats=7.320000,45.737000|7.314000,45.687000&profile=fastbike&alternativeidx=0&format=geojson", requests[1].Body);
        Assert.Equal(["Accept"], requests[1].Headers);
    }

    [Theory]
    [InlineData("datafile E10_N35.rd5 not found\n", "outside_area")]
    [InlineData("target island detected for section 0\n", "no_way")]
    [InlineData("no track found at pass=0\n", "no_way")]
    [InlineData("from-position not mapped in existing datafile\n", "no_way")]
    public async Task No_way_and_outside_the_area_say_which(string message, string code)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        orchard.Routing.Answer = _ => Task.FromResult(FakeRouting.Text(message, HttpStatusCode.BadRequest));

        var response = await AskAsync(user);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal(code, (await response.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("code").GetString());
    }

    [Theory]
    [InlineData("500")]
    [InlineData("timeout")]
    [InlineData("killed")]
    [InlineData("redirect")]
    [InlineData("page")]
    [InlineData("no line")]
    [InlineData("one point")]
    [InlineData("a point of one number")]
    [InlineData("nowhere")]
    [InlineData("endless")]
    [InlineData("refused")]
    [InlineData("late")]
    public async Task An_engine_in_trouble_is_unavailable(string trouble)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        static HttpResponseMessage Line(string coordinates) =>
            FakeRouting.Text($$$"""{"features":[{"geometry":{"coordinates":{{{coordinates}}}}}]}""");
        orchard.Routing.Answer = async ct =>
        {
            switch (trouble)
            {
                case "500":
                    return FakeRouting.Text("", HttpStatusCode.InternalServerError);
                case "timeout":
                    return FakeRouting.Text("track0 timeout after 20 seconds", HttpStatusCode.BadRequest);
                case "killed":
                    return FakeRouting.Text("operation killed by thread-priority-watchdog after 3 seconds", HttpStatusCode.BadRequest);
                case "redirect":
                    var redirect = FakeRouting.Text("", HttpStatusCode.TemporaryRedirect);
                    redirect.Headers.Location = new Uri("http://elsewhere.test/");
                    return redirect;
                case "page":
                    return FakeRouting.Text("<html>45.7376543</html>");
                case "no line":
                    return FakeRouting.Text("""{"features":[]}""");
                case "one point":
                    return Line("[[7.3,45.7,600]]");
                case "a point of one number":
                    return Line("[[7.3,45.7,600],[7.3]]");
                case "nowhere":
                    return Line("[[7.3,45.7,600],[7.3,95,600]]");
                case "endless":
                    return Line("[[7.3,45.7,600],[1e999,45.7,600]]");
                case "refused":
                    throw new HttpRequestException("Connection refused");
                default:
                    await Task.Delay(TimeSpan.FromSeconds(30), ct);
                    return FakeRouting.Text(FakeRouting.Way);
            }
        };

        var response = await AskAsync(user, from: [7.32, 45.7376543]);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.DoesNotContain("7376543", await response.Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains("45.7376", StringComparison.Ordinal));
        Assert.Single(orchard.Routing.Requests);
    }

    [Fact]
    public async Task The_points_are_not_in_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.OK, (await AskAsync(user, from: [7.32, 45.7391234])).StatusCode);
        orchard.Routing.Answer = _ => Task.FromResult(FakeRouting.Text("no track found", HttpStatusCode.BadRequest));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await AskAsync(user, from: [7.32, 45.7391234])).StatusCode);

        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains("45.7391", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Two_equal_points_are_a_leg_of_no_length()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await AskAsync(user, to: Start);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var leg = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal("[[7.32,45.737],[7.32,45.737]]", leg.GetProperty("coordinates").GetRawText());
        Assert.Equal("[null,null]", leg.GetProperty("altitude_m").GetRawText());
        Assert.Empty(orchard.Routing.Requests);
    }

    [Theory]
    [InlineData("""{"from":[7.3,45.7],"to":[7.3,95],"sport":"cycling"}""")]
    [InlineData("""{"from":[-180.1,45.7],"to":[7.3,45.7],"sport":"cycling"}""")]
    [InlineData("""{"from":[7.3],"to":[7.3,45.7],"sport":"cycling"}""")]
    [InlineData("""{"from":[7.3,45.7,600],"to":[7.3,45.8],"sport":"cycling"}""")]
    [InlineData("""{"from":[7.3,45.7],"sport":"cycling"}""")]
    [InlineData("""{"from":[7.3,45.0],"to":[7.3,45.91],"sport":"cycling"}""")]
    [InlineData("""{"from":[7.3,45.7],"to":[7.3,45.8]}""")]
    [InlineData("""{"from":[7.3,45.7],"to":[7.3,45.8],"sport":"swimming"}""")]
    [InlineData("""{"from":[7.3,45.7],"to":[7.3,45.8],"sport":"hiking","type":"road_biking"}""")]
    public async Task Wrong_input_is_refused(string body)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await user.PostAsync("/api/routes/legs", JsonSerializer.Deserialize<JsonElement>(body));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.False((await response.Content.ReadFromJsonAsync<JsonElement>(Token)).TryGetProperty("code", out _));
        Assert.Empty(orchard.Routing.Requests);
    }

    [Fact]
    public async Task Without_an_engine_nothing_can_be_drawn()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync("/api/routes/planner", Token)).StatusCode);
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        RoutingOptions options = null!;
        await scope.UsingAsync(s =>
        {
            options = s.ServiceProvider.GetRequiredService<IOptions<RoutingOptions>>().Value;
            return Task.CompletedTask;
        });
        options.Address = null;
        try
        {
            Assert.Equal(HttpStatusCode.NoContent, (await user.GetAsync("/api/routes/planner", Token)).StatusCode);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, (await AskAsync(user)).StatusCode);
        }
        finally
        {
            options.Address = FakeRouting.Address;
        }
        Assert.Empty(orchard.Routing.Requests);
    }

    [Fact]
    public async Task Only_active_users_can_ask()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var nobody = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        Assert.Equal(HttpStatusCode.Unauthorized, (await AskAsync(nobody)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await nobody.GetAsync("/api/routes/planner", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await AskAsync(pending)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync("/api/routes/planner", Token)).StatusCode);
        Assert.Empty(orchard.Routing.Requests);
    }

    [Fact]
    public void Numbers_have_a_dot_in_every_language()
    {
        var before = CultureInfo.CurrentCulture;
        CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("it-IT");
        try
        {
            Assert.Equal("7.320000,45.737000", RoutingClient.Written((7.32, 45.737)));
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }
}
