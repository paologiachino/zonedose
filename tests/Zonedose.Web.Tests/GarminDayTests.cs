using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using Zonedose.Garmin.Daily;

namespace Zonedose.Web.Tests;

/// <summary>One day in detail: the stored figures, and the curves read from Garmin when first opened.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminDayTests(OrchardFixture orchard)
{
    private sealed record ScoreOut(string Key, int? Value, string? Quality, double? Optimal_low, double? Optimal_high);

    private sealed record DayOut(
        DateOnly Date, int? Resting_hr, int? Hrv_last_night, int? Sleep_score, int? Hr_min, int? Hr_max, int? Hrv_5min_high,
        string? Sleep_start, string? Sleep_end, int? Awake_count, int? Nap_s, double? Sleep_respiration, int? Sleep_hr,
        int? Sleep_spo2_avg, int? Sleep_spo2_min, ScoreOut[] Sleep_scores);

    private sealed record EventOut(string Type, string Start, int Duration_s, int? Impact);

    private sealed record CurveOut(DateOnly Date, string Curve, string[] Times, int?[] Values, EventOut[] Events);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private DateOnly Today => DateOnly.FromDateTime(orchard.Clock.GetUtcNow().UtcDateTime);

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

    private static string Url(DateOnly day, string curve) => $"/api/garmin/daily/{Iso(day)}/curves/{curve}";

    private async Task<(HttpClient Client, string Id, string Key)> ConnectedUserAsync()
    {
        var (client, id) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        while (orchard.Garmin.CurveRequests.TryDequeue(out _))
        {
        }
        return (client, id, key);
    }

    private static async Task<CurveOut> CurveAsync(HttpClient client, DateOnly day, string curve) =>
        (await client.GetFromJsonAsync<CurveOut>(Url(day, curve), Token))!;

    /// <summary>Makes a stored curve look as if it had been read earlier (the clock is shared by every test).</summary>
    private async Task AgeAsync(string userId, DateOnly day, TimeSpan age)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        await using var cmd = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        await cmd.ExecuteNonQueryAsync(Token);
        await using var update = new NpgsqlCommand(
            $"UPDATE \"{orchard.ZonedoseTablePrefix}_zonedose_garmin_daily\" SET synced_at = $1 WHERE calendar_date = $2", conn, tx);
        update.Parameters.AddWithValue(orchard.Clock.GetUtcNow() - age);
        update.Parameters.AddWithValue(day);
        Assert.Equal(1, await update.ExecuteNonQueryAsync(Token));
        await tx.CommitAsync(Token);
    }

    [Fact]
    public async Task A_day_has_the_figures_of_the_list_and_those_only_its_pages_show()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-1);
        orchard.Garmin.AddDays(key, new FakeDay(day, RestingHr: 49, SleepScore: 77));
        await user.PostAsync("/api/garmin/sync");

        var d = (await user.GetFromJsonAsync<DayOut>($"/api/garmin/daily/{Iso(day)}", Token))!;

        Assert.Equal((day, 49, 55, 77), (d.Date, d.Resting_hr, d.Hrv_last_night, d.Sleep_score));
        Assert.Equal((45, 170), (d.Hr_min, d.Hr_max));
        Assert.Equal(79, d.Hrv_5min_high);
        // The watch's clock, with no offset: the evening before to the morning
        Assert.Equal((Iso(day.AddDays(-1)) + "T23:10:00", Iso(day) + "T06:55:00"), (d.Sleep_start, d.Sleep_end));
        Assert.Equal((2, 1200, 13.4), (d.Awake_count, d.Nap_s, d.Sleep_respiration));
        Assert.Equal((51, 95, 89), (d.Sleep_hr, d.Sleep_spo2_avg, d.Sleep_spo2_min));
        // The overall score has its own field
        Assert.Equal([new ScoreOut("remPercentage", 27, "GOOD", 21, 31)], d.Sleep_scores);
        Assert.Empty(orchard.Garmin.CurveRequests);
    }

    [Fact]
    public async Task A_day_without_data_is_empty_rather_than_an_error()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, _) = await ConnectedUserAsync();

        var d = (await user.GetFromJsonAsync<DayOut>($"/api/garmin/daily/{Iso(Today)}", Token))!;

        Assert.Equal(Today, d.Date);
        Assert.Null(d.Resting_hr);
        Assert.Null(d.Sleep_start);
        Assert.Empty(d.Sleep_scores);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync("/api/garmin/daily/not-a-date", Token)).StatusCode);
    }

    [Fact]
    public async Task The_hrv_curve_has_the_readings_of_the_night_at_the_local_time()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-10);
        orchard.Garmin.AddDays(key, new FakeDay(day, HrvLastNight: 62));

        var c = await CurveAsync(user, day, "hrv");

        Assert.Equal((day, "hrv"), (c.Date, c.Curve));
        Assert.Equal([Iso(day.AddDays(-1)) + "T23:30:00", Iso(day) + "T03:00:00"], c.Times);
        Assert.Equal([48, 62], c.Values);
        Assert.Empty(c.Events);
    }

    [Fact]
    public async Task The_body_battery_curve_is_in_order_with_what_charged_and_drained_it()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-10);
        orchard.Garmin.AddDays(key, new FakeDay(day, BodyBatteryHigh: 91, BodyBatteryLow: 18));

        var c = await CurveAsync(user, day, "body-battery");

        Assert.Equal([Iso(day) + "T00:00:00", Iso(day) + "T07:00:00", Iso(day) + "T22:15:00"], c.Times);
        Assert.Equal([40, 91, 18], c.Values);
        Assert.Equal(
            [new EventOut("SLEEP", Iso(day) + "T00:30:00", 23_400, 48), new EventOut("ACTIVITY", Iso(day) + "T17:00:00", 3_600, -22)],
            c.Events);
    }

    [Fact]
    public async Task The_heart_rate_curve_keeps_the_gaps()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-10);
        orchard.Garmin.AddDays(key, new FakeDay(day, RestingHr: 47));

        var c = await CurveAsync(user, day, "heart-rate");

        Assert.Equal(Iso(day) + "T00:00:00", c.Times[0]);
        Assert.Equal(Iso(day) + "T12:00:00", c.Times[2]);
        Assert.Equal([50, null, 96], c.Values);
    }

    [Fact]
    public async Task A_curve_read_two_days_after_its_day_is_never_asked_again()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-10);
        orchard.Garmin.AddDays(key, new FakeDay(day, HrvLastNight: 62));

        var first = await CurveAsync(user, day, "hrv");
        await AgeAsync(id, day, TimeSpan.FromDays(5));
        var second = await CurveAsync(user, day, "hrv");

        Assert.Equal(first.Values, second.Values);
        Assert.Single(orchard.Garmin.CurveRequests);
    }

    [Fact]
    public async Task Todays_curve_is_asked_again_after_ten_minutes_and_the_stored_one_serves_while_garmin_is_down()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        orchard.Garmin.AddDays(key, new FakeDay(Today, HrvLastNight: 60));

        await CurveAsync(user, Today, "hrv");
        await CurveAsync(user, Today, "hrv");
        Assert.Single(orchard.Garmin.CurveRequests);

        await AgeAsync(id, Today, TimeSpan.FromMinutes(11));
        orchard.Garmin.AddDays(key, new FakeDay(Today, HrvLastNight: 64));
        orchard.Garmin.Down = true;
        try
        {
            Assert.Equal([48, 60], (await CurveAsync(user, Today, "hrv")).Values);
        }
        finally
        {
            orchard.Garmin.Down = false;
        }
        Assert.Equal([48, 64], (await CurveAsync(user, Today, "hrv")).Values);
        Assert.Equal(2, orchard.Garmin.CurveRequests.Count);
    }

    [Fact]
    public async Task A_curve_garmin_does_not_have_is_empty_and_asked_again_only_after_a_day()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-10);

        Assert.Empty((await CurveAsync(user, day, "hrv")).Values);
        await AgeAsync(id, day, TimeSpan.FromHours(23));
        Assert.Empty((await CurveAsync(user, day, "hrv")).Values);
        Assert.Single(orchard.Garmin.CurveRequests);

        // The watch was synced late: the next day the curve is there
        orchard.Garmin.AddDays(key, new FakeDay(day));
        await AgeAsync(id, day, TimeSpan.FromHours(25));
        Assert.Equal([48, 55], (await CurveAsync(user, day, "hrv")).Values);
    }

    [Fact]
    public async Task Without_a_stored_curve_the_errors_are_those_of_the_sync()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var day = Today.AddDays(-10);
        var (keyless, _) = await orchard.ActiveUserAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await keyless.GetAsync(Url(day, "hrv"), Token)).StatusCode);

        var (user, _, key) = await ConnectedUserAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync(Url(day, "steps"), Token)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.GetAsync(Url(Today.AddDays(2), "hrv"), Token)).StatusCode);
        orchard.Garmin.Down = true;
        try
        {
            Assert.Equal(HttpStatusCode.BadGateway, (await user.GetAsync(Url(day, "hrv"), Token)).StatusCode);
        }
        finally
        {
            orchard.Garmin.Down = false;
        }
        orchard.Garmin.Revoke(key);
        Assert.Equal(HttpStatusCode.Conflict, (await user.GetAsync(Url(day, "hrv"), Token)).StatusCode);
    }

    [Fact]
    public async Task Curves_do_not_appear_among_the_days_and_each_user_reads_only_their_own()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, key) = await ConnectedUserAsync();
        var (bob, _, _) = await ConnectedUserAsync();
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        var day = Today.AddDays(-10);
        orchard.Garmin.AddDays(key, new FakeDay(day));
        Assert.NotEmpty((await CurveAsync(alice, day, "hrv")).Values);

        Assert.Empty((await alice.GetFromJsonAsync<JsonElement[]>("/api/garmin/daily", Token))!);
        Assert.Empty((await CurveAsync(bob, day, "hrv")).Values);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync(Url(day, "hrv"), Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync($"/api/garmin/daily/{Iso(day)}", Token)).StatusCode);
    }

    private static GarminCurvePoints Read(GarminCurve curve, string answer)
    {
        using var json = JsonDocument.Parse(answer);
        return curve.Read(new DateOnly(2026, 11, 30), json.RootElement.Clone());
    }

    [Theory]
    // Both starts in UTC: the day begins at local midnight, an hour earlier in UTC
    [InlineData("\"2026-11-29T23:00:00.0\"", "\"2026-11-29T23:00:00.0\"")]
    // Offsets written out, and milliseconds as text
    [InlineData("\"2026-11-29T23:00:00Z\"", "\"2026-11-30T00:00:00+01:00\"")]
    [InlineData("\"1795993200000\"", "\"1795996800000\"")]
    [InlineData("{\"date\": 1795993200000}", "{\"date\": 1795996800000}")]
    public void The_local_clock_is_found_however_garmin_writes_the_start_of_the_day(string gmt, string local)
    {
        var curve = Read(GarminCurve.HeartRate, $$"""
            {"startTimestampGMT": {{gmt}}, "startTimestampLocal": {{local}},
             "heartRateValueDescriptors": [{"index": 0, "key": "timestamp"}, {"index": 1, "key": "heartrate"}],
             "heartRateValues": [[1795993200000, 50]]}
            """);

        Assert.Equal([(new DateTime(2026, 11, 30), 50)], curve.Points);
    }

    [Theory]
    [InlineData("null")]
    [InlineData("[]")]
    [InlineData("{}")]
    [InlineData("\"unexpected\"")]
    [InlineData("""{"hrvReadings": null, "heartRateValues": null, "heartRateValueDescriptors": null}""")]
    [InlineData("""{"hrvReadings": [null, 3, {"hrvValue": 50}], "heartRateValues": [[1, 2]], "heartRateValueDescriptors": [{"index": 0, "key": "other"}]}""")]
    [InlineData("""[{"bodyBatteryValuesArray": [[5]], "bodyBatteryActivityEvent": [{}], "bodyBatteryValueDescriptorDTOList": [{"bodyBatteryValueDescriptorIndex": 7, "bodyBatteryValueDescriptorKey": "timestamp"}]}]""")]
    public void An_answer_with_nothing_readable_is_an_empty_curve(string answer)
    {
        Assert.All(GarminCurve.All, c =>
        {
            var curve = Read(c, answer);
            Assert.Empty(curve.Points);
            Assert.Empty(curve.Events);
        });
    }

    [Fact]
    public async Task A_report_without_readings_counts_as_nothing_and_is_asked_again_after_a_day()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var day = Today.AddDays(-10);
        orchard.Garmin.AddDays(key, new FakeDay(day, NoReadings: true));

        Assert.Empty((await CurveAsync(user, day, "heart-rate")).Values);
        orchard.Garmin.AddDays(key, new FakeDay(day));
        await AgeAsync(id, day, TimeSpan.FromHours(25));

        Assert.NotEmpty((await CurveAsync(user, day, "heart-rate")).Values);
    }
}
