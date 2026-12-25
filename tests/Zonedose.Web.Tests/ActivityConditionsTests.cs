using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace Zonedose.Web.Tests;

/// <summary>The conditions of now near an activity already done, with a fake weather service.</summary>
[Collection(OrchardCollection.Name)]
public sealed class ActivityConditionsTests(OrchardFixture orchard) : IDisposable
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    public void Dispose()
    {
        orchard.Weather.Answer = null;
        orchard.Weather.Requests.Clear();
    }

    /// <summary>A person with one synced activity; returns the address of its conditions.</summary>
    private async Task<(HttpClient Client, string Url)> WithActivityAsync(FakeActivity activity)
    {
        var (client, _) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, activity);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        return (client, $"/api/garmin/activities/{activity.Id}/conditions");
    }

    private static FakeActivity New() => FakeActivity.New(new DateTime(2026, 9, 1, 6, 0, 0, DateTimeKind.Utc));

    [Fact]
    public async Task The_conditions_come_with_the_places_of_the_track_and_only_those_are_sent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, url) = await WithActivityAsync(New().WithTrack(20));

        var answer = await user.GetFromJsonAsync<JsonElement>(url, Token);

        // A few hundred metres long: one place
        var point = Assert.Single(answer.GetProperty("points").EnumerateArray());
        Assert.Equal(["start", "highest", "finish"], point.GetProperty("roles").EnumerateArray().Select(r => r.GetString()));
        Assert.Equal("https://weather-site.test/", answer.GetProperty("site_url").GetString());
        var request = Assert.Single(orchard.Weather.Requests);
        Assert.Equal(["Accept"], request.Headers);
        var sent = JsonDocument.Parse(request.Body).RootElement;
        Assert.Equal(["points"], sent.EnumerateObject().Select(p => p.Name));
        var place = Assert.Single(sent.GetProperty("points").EnumerateArray());
        Assert.Equal(["lat", "lon", "elevation"], place.EnumerateObject().Select(p => p.Name));
        Assert.Equal(45.07, place.GetProperty("lat").GetDouble(), 6);
        Assert.Equal(7.68, place.GetProperty("lon").GetDouble(), 6);
    }

    [Fact]
    public async Task Only_the_owner_gets_them_and_only_with_a_track()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (_, url) = await WithActivityAsync(New().WithTrack(5));
        var (other, without) = await WithActivityAsync(New());

        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(url, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(without, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await orchard.ClientFor(OrchardFixture.SiteHost).GetAsync(url, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await orchard.SignedInAsync(GoogleUser.New())).GetAsync(url, Token)).StatusCode);
        Assert.Empty(orchard.Weather.Requests);
    }

    [Fact]
    public async Task A_service_in_trouble_is_unavailable()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, url) = await WithActivityAsync(New().WithTrack(5));
        orchard.Weather.Answer = _ => Task.FromResult(FakeWeather.Json("{}", HttpStatusCode.InternalServerError));

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await user.GetAsync(url, Token)).StatusCode);
    }
}
