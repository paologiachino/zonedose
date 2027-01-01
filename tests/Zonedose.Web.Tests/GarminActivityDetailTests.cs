using System.Net;
using System.Text.Json;

namespace Zonedose.Web.Tests;

/// <summary>One activity with the figures of Garmin's summary beyond the list's.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminActivityDetailTests(OrchardFixture orchard)
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 11, 3, 7, 0, 0, DateTimeKind.Utc);

    private async Task<(HttpClient Client, string Key)> ConnectedUserAsync()
    {
        var (client, _) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, key);
    }

    private static async Task<JsonElement> DetailAsync(HttpClient client, long id)
    {
        var response = await client.GetAsync($"/api/garmin/activities/{id}", Token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Token));
        return doc.RootElement.Clone();
    }

    [Fact]
    public async Task The_detail_reads_zones_power_and_training_effect_from_the_stored_summary()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, key) = await ConnectedUserAsync();
        var run = FakeActivity.New(Day, "Synthetic tempo run");
        orchard.Garmin.AddActivities(key, run);
        Assert.Equal(HttpStatusCode.OK, (await user.PostAsync("/api/garmin/sync")).StatusCode);

        var d = await DetailAsync(user, run.Id);

        Assert.Equal(run.Id, d.GetProperty("activity").GetProperty("id").GetInt64());
        Assert.Equal("Synthetic tempo run", d.GetProperty("activity").GetProperty("name").GetString());
        Assert.Equal(2950, d.GetProperty("durations").GetProperty("moving_s").GetDouble());
        Assert.Equal(118, d.GetProperty("elevation").GetProperty("loss_m").GetDouble());
        Assert.Equal(3.33, d.GetProperty("speed").GetProperty("average_mps").GetDouble());
        Assert.Equal(172, d.GetProperty("cadence").GetProperty("run_average_spm").GetDouble());
        Assert.Equal(JsonValueKind.Null, d.GetProperty("cadence").GetProperty("bike_average_rpm").ValueKind);
        Assert.Equal(116.2, d.GetProperty("running_dynamics").GetProperty("stride_length_cm").GetDouble());
        Assert.Equal([300, 900, 1200, 500, 100.5], d.GetProperty("hr_zones_s").EnumerateArray().Select(z => z.GetDouble()));
        Assert.Equal([100, 200, 900, 1300, 400, 80, 20], d.GetProperty("power_zones_s").EnumerateArray().Select(z => z.GetDouble()));

        var power = d.GetProperty("power");
        Assert.Equal((260, 480, 272), (power.GetProperty("average_w").GetDouble(), power.GetProperty("max_w").GetDouble(),
            power.GetProperty("normalized_w").GetDouble()));
        Assert.Equal([(5, 450.0), (60, 360.0), (1200, 275.0)], power.GetProperty("curve").EnumerateArray()
            .Select(p => (p.GetProperty("seconds").GetInt32(), p.GetProperty("watts").GetDouble())));

        var training = d.GetProperty("training");
        Assert.Equal(3.4, training.GetProperty("aerobic_effect").GetDouble());
        Assert.Equal(1.2, training.GetProperty("anaerobic_effect").GetDouble());
        Assert.Equal("TEMPO", training.GetProperty("effect_label").GetString());
        Assert.Equal(145.2, training.GetProperty("load").GetDouble());
        Assert.Equal(53, training.GetProperty("vo2max").GetDouble());
    }

    [Fact]
    public async Task Without_a_power_meter_the_power_figures_are_null()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, key) = await ConnectedUserAsync();
        var run = FakeActivity.New(Day) with { Power = false };
        orchard.Garmin.AddActivities(key, run);
        await user.PostAsync("/api/garmin/sync");

        var d = await DetailAsync(user, run.Id);

        Assert.Equal(JsonValueKind.Null, d.GetProperty("power").GetProperty("average_w").ValueKind);
        Assert.Equal(JsonValueKind.Null, d.GetProperty("power").GetProperty("curve").ValueKind);
        Assert.Equal(JsonValueKind.Null, d.GetProperty("power_zones_s").ValueKind);
        Assert.Equal(5, d.GetProperty("hr_zones_s").GetArrayLength());
    }

    [Fact]
    public async Task Someone_else_s_or_an_unknown_activity_is_not_found()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, key) = await ConnectedUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        var run = FakeActivity.New(Day);
        orchard.Garmin.AddActivities(key, run);
        await alice.PostAsync("/api/garmin/sync");

        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/garmin/activities/{run.Id}", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await alice.GetAsync("/api/garmin/activities/1", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync($"/api/garmin/activities/{run.Id}", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await orchard.ClientFor(OrchardFixture.SiteHost).GetAsync($"/api/garmin/activities/{run.Id}", Token)).StatusCode);
    }
}
