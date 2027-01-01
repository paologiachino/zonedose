using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Users;
using Zonedose.Routes;

namespace Zonedose.Web.Tests;

/// <summary>Routes drawn on the map through the API: saved as sent, changed, downloaded.</summary>
[Collection(OrchardCollection.Name)]
public sealed class RouteDrawingTests(OrchardFixture orchard)
{
    private const string Path = "/api/routes";

    private static readonly double[][] Line = [[7.25, 45.5], [7.25, 45.51], [7.25, 45.52]];

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static object Point(double lon, double lat, int at, bool straight = false) => new { lon, lat, straight, at };

    private static object Named(string name) => new { lon = 7.25, lat = 45.52, straight = false, at = 2, name };

    private static Dictionary<string, object?> Drawing(params (string Key, object? Value)[] changes)
    {
        var body = new Dictionary<string, object?>
        {
            ["name"] = "Drawn tour",
            ["sport"] = "cycling",
            ["type"] = "gravel_cycling",
            ["points"] = new[] { Point(7.2501, 45.5, 0), Point(7.25, 45.52, 2, straight: true) },
            ["coordinates"] = Line,
            ["altitude_m"] = new double?[] { 600, 650, 630 },
        };
        foreach (var (key, value) in changes)
        {
            body[key] = value;
        }
        return body;
    }

    private static async Task<JsonElement> ReadAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        Assert.Equal(expected, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>(Token);
    }

    private static async Task<JsonElement> DrawnAsync(HttpClient client, params (string Key, object? Value)[] changes) =>
        await ReadAsync(await client.PostAsync($"{Path}/drawn", Drawing(changes)), HttpStatusCode.Created);

    private static async Task<long> ImportedAsync(HttpClient client)
    {
        const string gpx = """
            <gpx version="1.1"><trk><trkseg><trkpt lat="45.5" lon="7.25"/><trkpt lat="45.6" lon="7.25"/></trkseg></trk></gpx>
            """;
        return (await ReadAsync(await client.PostAsync(Path, new { gpx, sport = "cycling" }), HttpStatusCode.Created)).GetProperty("id").GetInt64();
    }

    private static Task<HttpResponseMessage> RedrawAsync(HttpClient client, long id, params (string Key, object? Value)[] changes) =>
        client.SendApiAsync(HttpMethod.Put, $"{Path}/{id}/drawing", Drawing(changes));

    [Fact]
    public async Task A_drawing_is_saved_as_sent()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await user.PostAsync($"{Path}/drawn", Drawing(("name", "  Drawn tour ")));
        var saved = await ReadAsync(response, HttpStatusCode.Created);

        Assert.Equal($"{Path}/{saved.GetProperty("id").GetInt64()}", response.Headers.Location?.ToString());
        var read = await user.GetFromJsonAsync<JsonElement>(response.Headers.Location, Token);
        Assert.Equal(saved.GetRawText(), read.GetRawText());
        Assert.Equal(("Drawn tour", "cycling", "gravel_cycling"),
            (read.GetProperty("name").GetString(), read.GetProperty("sport").GetString(), read.GetProperty("type").GetString()));
        Assert.Equal("[[7.25,45.5],[7.25,45.51],[7.25,45.52]]", read.GetProperty("coordinates").GetRawText());
        Assert.Equal("[600,650,630]", read.GetProperty("altitude_m").GetRawText());
        Assert.Equal("""[{"lon":7.2501,"lat":45.5,"straight":false,"at":0},{"lon":7.25,"lat":45.52,"straight":true,"at":2}]""",
            read.GetProperty("drawing").GetRawText());

        // Worked out here, not taken from the page
        Assert.Equal(2224, read.GetProperty("length_m").GetDouble(), 1.0);
        Assert.Equal(50, read.GetProperty("gain_m").GetDouble(), 4.0);
        Assert.Equal(20, read.GetProperty("loss_m").GetDouble(), 4.0);
        Assert.Equal(0, read.GetProperty("segments").GetArrayLength());
    }

    [Fact]
    public async Task The_way_back_of_a_drawing_is_kept()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var saved = await DrawnAsync(user, ("points", new object[]
        {
            Point(7.25, 45.5, 0), Point(7.25, 45.51, 1), new { lon = 7.25, lat = 45.52, straight = false, back = true, at = 2 },
        }));
        Assert.Equal([false, false, true], saved.GetProperty("drawing").EnumerateArray().Select(p => p.TryGetProperty("back", out var back) && back.GetBoolean()));
    }

    [Fact]
    public async Task The_place_a_point_is_on_is_kept()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var saved = await DrawnAsync(user, ("points", new[] { Point(7.25, 45.5, 0), Named("Synthetic hut") }));
        Assert.False(saved.GetProperty("drawing")[0].TryGetProperty("name", out _));
        Assert.Equal("Synthetic hut", saved.GetProperty("drawing")[1].GetProperty("name").GetString());
    }

    [Fact]
    public async Task A_line_with_some_altitudes_has_a_climb()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var some = await DrawnAsync(user, ("altitude_m", new double?[] { 600, null, 700 }));
        Assert.Equal(100, some.GetProperty("gain_m").GetDouble(), 4.0);
        Assert.Equal(JsonValueKind.Null, some.GetProperty("altitude_m")[1].ValueKind);

        // One found nowhere on earth is missing, as in a GPX
        var none = await DrawnAsync(user, ("altitude_m", new double?[] { null, -8192, 1e300 }));
        Assert.Equal(JsonValueKind.Null, none.GetProperty("gain_m").ValueKind);
        Assert.Equal("[null,null,null]", none.GetProperty("altitude_m").GetRawText());
    }

    [Fact]
    public async Task A_drawing_can_be_changed()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var before = await DrawnAsync(user);
        var id = before.GetProperty("id").GetInt64();

        var after = await ReadAsync(await RedrawAsync(user, id,
            ("name", "Another"), ("sport", "hiking"), ("type", null), ("altitude_m", new double?[] { null, null }),
            ("coordinates", new double[][] { [7.3, 45.5], [7.3, 45.6] }),
            ("points", new[] { Point(7.3, 45.5, 0), Point(7.3, 45.6, 1) })), HttpStatusCode.OK);

        Assert.Equal(id, after.GetProperty("id").GetInt64());
        Assert.Equal(before.GetProperty("imported_at").GetDateTimeOffset(), after.GetProperty("imported_at").GetDateTimeOffset());
        Assert.Equal(("Another", "hiking"), (after.GetProperty("name").GetString(), after.GetProperty("sport").GetString()));
        Assert.Equal(JsonValueKind.Null, after.GetProperty("type").ValueKind);
        Assert.Equal(JsonValueKind.Null, after.GetProperty("gain_m").ValueKind);
        Assert.Equal(11_120, after.GetProperty("length_m").GetDouble(), 10.0);
        Assert.Equal("[[7.3,45.5],[7.3,45.6]]", after.GetProperty("coordinates").GetRawText());
        Assert.Equal(1, after.GetProperty("drawing")[1].GetProperty("at").GetInt32());
        Assert.Equal(1, (await user.GetFromJsonAsync<JsonElement>(Path, Token)).GetArrayLength());
    }

    [Fact]
    public async Task An_imported_route_has_no_drawing_and_cannot_be_drawn_again()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var id = await ImportedAsync(user);

        Assert.Equal(HttpStatusCode.Conflict, (await RedrawAsync(user, id)).StatusCode);

        var route = await user.GetFromJsonAsync<JsonElement>($"{Path}/{id}", Token);
        Assert.Equal(JsonValueKind.Null, route.GetProperty("drawing").ValueKind);
        Assert.Equal(2, route.GetProperty("coordinates").GetArrayLength());
    }

    public static TheoryData<string> Wrong =>
    [
        "no points", "one point", "101 points", "null point", "a point nowhere", "too far apart",
        "no line", "50001 in the line", "a place of three numbers", "a null place", "a place nowhere", "no length",
        "no altitudes", "one altitude less",
        "blank name of a point", "long name of a point", "name of a point on two lines",
        "not from the start", "not to the end", "not increasing", "beyond the line",
        "no name", "blank name", "long name", "no sport", "wrong type",
    ];

    [Theory]
    [MemberData(nameof(Wrong))]
    public async Task Wrong_drawings_are_refused(string wrong)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var start = Point(7.25, 45.5, 0);
        var end = Point(7.25, 45.52, 2);
        (string, object?)[] changes = wrong switch
        {
            "no points" => [("points", null)],
            "one point" => [("points", new[] { start })],
            "101 points" => Long(101),
            "null point" => [("points", new[] { start, null })],
            "a point nowhere" => [("points", new[] { start, Point(7.25, 95, 2) })],
            "too far apart" => [("points", new[] { start, Point(7.25, 46.5, 2) })],
            "no line" => [("coordinates", null)],
            "50001 in the line" => [("coordinates", Enumerable.Range(0, 50_001).Select(i => new[] { 7.25, 45.5 + i / 1e6 }).ToArray()),
                ("altitude_m", new double?[50_001]), ("points", new[] { start, Point(7.25, 45.55, 50_000) })],
            "a place of three numbers" => [("coordinates", new double[][] { [7.25, 45.5, 600], [7.25, 45.51], [7.25, 45.52] })],
            "a null place" => [("coordinates", new double[]?[] { [7.25, 45.5], null, [7.25, 45.52] })],
            "a place nowhere" => [("coordinates", new double[][] { [7.25, 45.5], [181, 45.51], [7.25, 45.52] })],
            "no length" => [("coordinates", new double[][] { [7.25, 45.5], [7.25, 45.5], [7.25, 45.5] })],
            "no altitudes" => [("altitude_m", null)],
            "one altitude less" => [("altitude_m", new double?[] { 600, 650 })],
            "blank name of a point" => [("points", new[] { start, Named(" ") })],
            "long name of a point" => [("points", new[] { start, Named(new string('a', 101)) })],
            "name of a point on two lines" => [("points", new[] { start, Named("Synthetic\nhut") })],
            "not from the start" => [("points", new[] { Point(7.25, 45.5, 1), end })],
            "not to the end" => [("points", new[] { start, Point(7.25, 45.51, 1) })],
            "not increasing" => [("points", new[] { start, Point(7.25, 45.51, 0), end })],
            "beyond the line" => [("points", new[] { start, Point(7.25, 45.51, 5), end })],
            "no name" => [("name", null)],
            "blank name" => [("name", "  ")],
            "long name" => [("name", new string('a', 101))],
            "no sport" => [("sport", null)],
            _ => [("type", "skate_skiing")],
        };

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.PostAsync($"{Path}/drawn", Drawing(changes))).StatusCode);
        Assert.Equal(0, (await user.GetFromJsonAsync<JsonElement>(Path, Token)).GetArrayLength());
    }

    [Fact]
    public async Task A_hundred_points_are_fine()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(100, (await DrawnAsync(user, Long(100))).GetProperty("drawing").GetArrayLength());
    }

    /// <summary>A line of as many points, all placed by hand.</summary>
    private static (string, object?)[] Long(int count) =>
    [
        ("coordinates", Enumerable.Range(0, count).Select(i => new[] { 7.25, 45.5 + i / 1000.0 }).ToArray()),
        ("altitude_m", new double?[count]),
        ("points", Enumerable.Range(0, count).Select(i => Point(7.25, 45.5 + i / 1000.0, i)).ToArray()),
    ];

    [Fact]
    public async Task Any_route_is_downloaded_as_gpx()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var drawn = (await DrawnAsync(user, ("name", "Città/alta <1>"))).GetProperty("id").GetInt64();

        var response = await user.GetAsync($"{Path}/{drawn}/gpx", Token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/gpx+xml", response.Content.Headers.ContentType?.MediaType);
        var file = response.Content.Headers.ContentDisposition!;
        Assert.Equal("attachment", file.DispositionType);
        Assert.Equal("Città-alta -1-.gpx", file.FileNameStar);
        Assert.Matches("^\"?[A-Za-z0-9_ .-]+\"?$", file.FileName);
        var gpx = GpxReader.Read(await response.Content.ReadAsStringAsync(Token));
        Assert.Equal("Città/alta <1>", gpx.Name);
        Assert.Equal([45.5, 45.51, 45.52], gpx.Line.Latitudes);
        Assert.Equal([600, 650, 630], gpx.Line.AltitudesMeters);

        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync($"{Path}/{await ImportedAsync(user)}/gpx", Token)).StatusCode);
    }

    [Fact]
    public async Task Row_security_covers_the_drawing()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        var id = (await DrawnAsync(alice)).GetProperty("id").GetInt64();

        Assert.Equal(HttpStatusCode.NotFound, (await RedrawAsync(bob, id, ("name", "Taken"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"{Path}/{id}/gpx", Token)).StatusCode);
        Assert.Equal("Drawn tour", (await alice.GetFromJsonAsync<JsonElement>($"{Path}/{id}", Token)).GetProperty("name").GetString());

        Assert.Equal(1, await VisibleDrawingsAsync(aliceId));
        Assert.Equal(0, await VisibleDrawingsAsync(bobId));
    }

    [Fact]
    public async Task It_goes_away_with_the_account()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        await DrawnAsync(user);

        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(async s =>
        {
            var users = s.ServiceProvider.GetRequiredService<UserManager<IUser>>();
            Assert.True((await users.DeleteAsync((await users.FindByIdAsync(id))!)).Succeeded);
        });

        Assert.Equal(0, await VisibleDrawingsAsync(id));
        Assert.Equal(HttpStatusCode.Unauthorized, (await user.PostAsync($"{Path}/drawn", Drawing())).StatusCode);
    }

    [Fact]
    public async Task Only_active_users_draw()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        foreach (var (client, expected) in new[] { (anonymous, HttpStatusCode.Unauthorized), (pending, HttpStatusCode.Forbidden) })
        {
            Assert.Equal(expected, (await client.PostAsync($"{Path}/drawn", Drawing())).StatusCode);
            Assert.Equal(expected, (await RedrawAsync(client, 1)).StatusCode);
            Assert.Equal(expected, (await client.GetAsync($"{Path}/1/gpx", Token)).StatusCode);
        }
    }

    [Fact]
    public async Task Names_and_places_never_reach_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var name = "Secret " + Guid.NewGuid().ToString("N");
        (string, object?)[] secret = [("name", name), ("points", new[] { Point(7.25, 45.5019876, 0), Point(7.25, 45.52, 2) })];

        var id = (await DrawnAsync(user, secret)).GetProperty("id").GetInt64();
        await RedrawAsync(user, id, secret);
        await RedrawAsync(user, id, [.. secret, ("altitude_m", null)]);
        await user.GetAsync($"{Path}/{id}/gpx", Token);

        Assert.DoesNotContain(orchard.Logs.Lines, line =>
            line.Contains(name, StringComparison.Ordinal) || line.Contains("5019876", StringComparison.Ordinal));
    }

    /// <summary>No WHERE on the person: only the policy decides what is visible.</summary>
    private async Task<long> VisibleDrawingsAsync(string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        await using var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn, tx);
        set.Parameters.AddWithValue(userId);
        await set.ExecuteNonQueryAsync(Token);
        await using var count = new NpgsqlCommand(
            $"SELECT count(*) FROM \"{orchard.ZonedoseTablePrefix}_zonedose_routes\" WHERE drawing IS NOT NULL", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }
}
