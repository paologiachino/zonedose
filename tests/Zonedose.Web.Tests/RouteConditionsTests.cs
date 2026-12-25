using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using OrchardCore.Environment.Shell;
using Zonedose.Routes.Weather;

namespace Zonedose.Web.Tests;

/// <summary>The conditions measured near a route, through the API, with a fake weather service.</summary>
[Collection(OrchardCollection.Name)]
public sealed class RouteConditionsTests(OrchardFixture orchard) : IDisposable
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    public void Dispose()
    {
        orchard.Weather.Answer = null;
        orchard.Weather.Requests.Clear();
    }

    /// <summary>A route of about 22 km with its top in the middle; returns its address.</summary>
    private static async Task<string> ImportedAsync(HttpClient client, string latitude = "45.5")
    {
        var gpx = $"""
            <gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Synthetic tour</name><trkseg>
            <trkpt lat="{latitude}" lon="7.25"><ele>600</ele></trkpt><trkpt lat="45.6" lon="7.25"><ele>2400</ele></trkpt><trkpt lat="45.7" lon="7.25"/>
            </trkseg></trk></gpx>
            """;
        var response = await client.PostAsync("/api/routes", new { gpx, sport = "cycling", name = (string?)null });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return response.Headers.Location!.ToString();
    }

    [Fact]
    public async Task The_conditions_come_with_the_places_of_the_route()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var answer = await user.GetFromJsonAsync<JsonElement>(await ImportedAsync(user) + "/conditions", Token);

        Assert.True(answer.GetProperty("can_read_stations").GetBoolean());
        Assert.Equal("https://weather-site.test/", answer.GetProperty("site_url").GetString());
        Assert.Equal("CC BY 4.0", answer.GetProperty("source").GetProperty("licence").GetString());
        var points = answer.GetProperty("points").EnumerateArray().ToArray();
        Assert.Equal(["start", "highest", "finish"], points.Select(p => p.GetProperty("roles")[0].GetString()));
        Assert.Equal(11_120, points[1].GetProperty("from_start_m").GetDouble(), 20.0);
        Assert.Equal(2400, points[1].GetProperty("elevation_m").GetDouble());
        Assert.Equal(JsonValueKind.Null, points[2].GetProperty("elevation_m").ValueKind);

        // Each place has its own answer
        Assert.Equal([0, 1, 2], points.Select(p => p.GetProperty("current").GetProperty("snow_depth").GetProperty("value").GetDouble()));
        var snow = points[0].GetProperty("current").GetProperty("snow_depth");
        Assert.Equal("cm", snow.GetProperty("unit").GetString());
        Assert.Equal(new DateTimeOffset(2026, 12, 24, 14, 0, 0, TimeSpan.Zero), snow.GetProperty("measured_at").GetDateTimeOffset());
        Assert.Equal("Synthetic station", snow.GetProperty("station").GetProperty("name").GetString());
        Assert.Equal((2.1, 20), (snow.GetProperty("distance_km").GetDouble(), snow.GetProperty("elevation_difference_m").GetDouble()));

        // Where the station is, for the map; a service that does not say it is fine too
        Assert.Equal((45.61, 7.32), (snow.GetProperty("station").GetProperty("latitude").GetDouble(), snow.GetProperty("station").GetProperty("longitude").GetDouble()));
        var older = points[0].GetProperty("last_24_hours").GetProperty("precipitation").GetProperty("station");
        Assert.Equal(JsonValueKind.Null, older.GetProperty("latitude").ValueKind);

        // "No data" stays null, and 0 stays 0
        Assert.Equal(JsonValueKind.Null, points[0].GetProperty("current").GetProperty("temperature").ValueKind);
        var day = points[0].GetProperty("last_24_hours");
        Assert.Equal(JsonValueKind.Null, day.GetProperty("snow_depth_change").ValueKind);
        Assert.Equal(0, day.GetProperty("precipitation").GetProperty("total").GetDouble());
        Assert.Equal(24, points[0].GetProperty("last_72_hours").GetProperty("precipitation").GetProperty("hours").GetInt32());
    }

    [Fact]
    public async Task Only_places_are_sent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync(await ImportedAsync(user) + "/conditions", Token)).StatusCode);

        var request = Assert.Single(orchard.Weather.Requests);
        Assert.Equal(("POST", "http://weather.test/api/v1/conditions"), (request.Method, request.Url));
        Assert.Equal("""{"points":[{"lat":45.5,"lon":7.25,"elevation":600},{"lat":45.6,"lon":7.25,"elevation":2400},{"lat":45.7,"lon":7.25}]}""", request.Body);
        Assert.Equal(["Accept"], request.Headers);
    }

    [Fact]
    public async Task Without_a_service_there_is_no_content()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var url = await ImportedAsync(user);
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        WeatherOptions options = null!;
        await scope.UsingAsync(s =>
        {
            options = s.ServiceProvider.GetRequiredService<IOptions<WeatherOptions>>().Value;
            return Task.CompletedTask;
        });
        options.Address = null;
        try
        {
            Assert.Equal(HttpStatusCode.NoContent, (await user.GetAsync(url + "/conditions", Token)).StatusCode);
        }
        finally
        {
            options.Address = FakeWeather.Address;
        }
        Assert.Empty(orchard.Weather.Requests);
    }

    [Theory]
    [InlineData("500")]
    [InlineData("429")]
    [InlineData("redirect")]
    [InlineData("page")]
    [InlineData("no points")]
    [InlineData("null points")]
    [InlineData("one less")]
    [InlineData("endless value")]
    [InlineData("endless distance")]
    [InlineData("too large")]
    [InlineData("refused")]
    [InlineData("late")]
    public async Task A_service_in_trouble_is_unavailable_and_the_route_is_not(string trouble)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var url = await ImportedAsync(user, "45.4987123");
        orchard.Weather.Answer = async ct =>
        {
            switch (trouble)
            {
                case "500":
                    return FakeWeather.Json("{}", HttpStatusCode.InternalServerError);
                case "429":
                    return FakeWeather.Json("{}", HttpStatusCode.TooManyRequests);
                case "redirect":
                    var redirect = FakeWeather.Json("{}", HttpStatusCode.TemporaryRedirect);
                    redirect.Headers.Location = new Uri("http://elsewhere.test/");
                    return redirect;
                case "page":
                    return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>45.4987123</html>") };
                case "no points":
                    return FakeWeather.Json("""{"source":{"name":"a","url":"b","licence":"c","note":"d"}}""");
                case "null points":
                    return FakeWeather.Json("""{"source":{"name":"a","url":"b","licence":"c","note":"d"},"points":[null,null,null]}""");
                case "one less":
                    return FakeWeather.Json(FakeWeather.Conditions(2));
                case "endless value":
                    return FakeWeather.Json(FakeWeather.Conditions(3).Replace("\"value\":1,", "\"value\":1e999,", StringComparison.Ordinal));
                case "endless distance":
                    return FakeWeather.Json(FakeWeather.Conditions(3).Replace("\"distance_km\":2.1", "\"distance_km\":1e999", StringComparison.Ordinal));
                case "too large":
                    return FakeWeather.Json(FakeWeather.Conditions(3) + new string(' ', 256 * 1024));
                case "refused":
                    throw new HttpRequestException("Connection refused");
                default:
                    await Task.Delay(TimeSpan.FromSeconds(30), ct);
                    return FakeWeather.Json(FakeWeather.Conditions(3));
            }
        };

        var response = await user.GetAsync(url + "/conditions", Token);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.DoesNotContain("4987123", await response.Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
        Assert.Single(orchard.Weather.Requests);
        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync(url, Token)).StatusCode);
        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains("4987123", StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_places_are_not_in_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync(await ImportedAsync(user, "45.4976543") + "/conditions", Token)).StatusCode);

        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains("4976543", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Only_the_owner_of_the_route_gets_them()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _) = await orchard.ActiveUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var url = await ImportedAsync(alice) + "/conditions";

        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync(url, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await orchard.ClientFor(OrchardFixture.SiteHost).GetAsync(url, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await orchard.SignedInAsync(GoogleUser.New())).GetAsync(url, Token)).StatusCode);
        Assert.Empty(orchard.Weather.Requests);
    }

    [Fact]
    public async Task A_service_that_does_not_say_it_cannot_read_stations()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var url = await ImportedAsync(user) + "/conditions";
        orchard.Weather.Answer = _ => Task.FromResult(FakeWeather.Json(
            FakeWeather.Conditions(3).Replace("\"can_read_stations\":true,", "", StringComparison.Ordinal)));

        Assert.False((await user.GetFromJsonAsync<JsonElement>(url, Token)).GetProperty("can_read_stations").GetBoolean());
    }

    [Fact]
    public async Task A_station_is_read_with_its_number_only()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await user.PostAsync("/api/routes/stations/1340/read", new { });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var answer = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.True(answer.GetProperty("read").GetBoolean());
        Assert.Equal(new DateTimeOffset(2026, 12, 24, 14, 20, 0, TimeSpan.Zero), answer.GetProperty("read_at").GetDateTimeOffset());
        var request = Assert.Single(orchard.Weather.Requests);
        Assert.Equal(("POST", "http://weather.test/api/v1/stations/1340/read", ""), (request.Method, request.Url, request.Body));
        Assert.Equal(["Accept"], request.Headers);
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound, "{}", HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.TooManyRequests, "{}", HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.ServiceUnavailable, "{}", HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.InternalServerError, "{}", HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.OK, "{}", HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.OK, "<html>", HttpStatusCode.ServiceUnavailable)]
    public async Task A_station_that_was_not_read_says_why(HttpStatusCode status, string body, HttpStatusCode expected)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        orchard.Weather.Answer = _ => Task.FromResult(FakeWeather.Json(body, status));

        Assert.Equal(expected, (await user.PostAsync("/api/routes/stations/1340/read", new { })).StatusCode);
        // Never twice on its own: it weighs on the source
        Assert.Single(orchard.Weather.Requests);
    }

    [Fact]
    public async Task A_station_can_take_longer_than_the_conditions()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        orchard.Weather.Answer = async ct =>
        {
            await Task.Delay(TimeSpan.FromSeconds(3), ct);
            return FakeWeather.Json("""{"read":false,"read_at":"2026-12-24T14:20:00+00:00"}""");
        };

        Assert.Equal(HttpStatusCode.OK, (await user.PostAsync("/api/routes/stations/1340/read", new { })).StatusCode);
    }

    [Fact]
    public async Task Only_active_users_have_a_station_read()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        const string url = "/api/routes/stations/1340/read";

        Assert.Equal(HttpStatusCode.Unauthorized, (await orchard.ClientFor(OrchardFixture.SiteHost).PostAsync(url, new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await orchard.SignedInAsync(GoogleUser.New())).PostAsync(url, new { })).StatusCode);
        Assert.Empty(orchard.Weather.Requests);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", null)]
    [InlineData("http://meteo-vda:8080", "http://meteo-vda:8080/")]
    [InlineData("https://example.test/weather", "https://example.test/weather/")]
    public void The_address_is_optional(string? value, string? expected) =>
        Assert.Equal(expected, Configured(value)["OrchardCore:Zonedose:Routes:Weather:Address"]);

    [Theory]
    [InlineData("meteo-vda:8080")]
    [InlineData("/weather")]
    [InlineData("ftp://meteo-vda/")]
    public void A_wrong_address_stops_the_start(string value) =>
        Assert.Contains("ZONEDOSE_WEATHER_URL", Assert.Throws<InvalidOperationException>(() => Configured(value)).Message, StringComparison.Ordinal);

    [Fact]
    public void The_website_has_its_own_address()
    {
        Assert.Null(Configured("http://meteo-vda:8080")["OrchardCore:Zonedose:Routes:Weather:Site"]);
        Assert.Equal("https://weather.test/", Configured(null, "https://weather.test")["OrchardCore:Zonedose:Routes:Weather:Site"]);
        Assert.Contains("ZONEDOSE_WEATHER_SITE_URL",
            Assert.Throws<InvalidOperationException>(() => Configured(null, "javascript:alert(1)")).Message, StringComparison.Ordinal);
    }

    private static ConfigurationManager Configured(string? address, string? site = null)
    {
        var configuration = new ConfigurationManager();
        configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ZONEDOSE_DB_CONNECTION"] = "Host=unused",
            ["ZONEDOSE_WEATHER_URL"] = address,
            ["ZONEDOSE_WEATHER_SITE_URL"] = site,
        });
        ZonedoseConfiguration.Apply(configuration, migrate: false);
        return configuration;
    }
}
