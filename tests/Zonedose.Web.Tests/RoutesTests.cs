using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Users;
using Zonedose.Accounts.Services;
using Zonedose.Routes;

namespace Zonedose.Web.Tests;

/// <summary>Planned routes through the API: imported from a GPX, private, deleted with the account.</summary>
[Collection(OrchardCollection.Name)]
public sealed class RoutesTests(OrchardFixture orchard)
{
    private sealed record RouteOut(long Id, string Name, string Sport, string? Type, double Length_m, double? Gain_m, double? Loss_m, DateTimeOffset Imported_at,
        double[][]? Coordinates, double[]? Distance_m, double?[]? Altitude_m);

    private const string Path = "/api/routes";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private string Table => $"\"{orchard.ZonedoseTablePrefix}_zonedose_routes\"";

    private static string Gpx(string? name = "Synthetic tour", string firstLatitude = "45.5") => $"""
        <gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk>{(name is null ? "" : $"<name>{name}</name>")}<trkseg>
        <trkpt lat="{firstLatitude}" lon="7.25"><ele>600</ele></trkpt><trkpt lat="45.51" lon="7.25"><ele>650</ele></trkpt><trkpt lat="45.52" lon="7.25"><ele>630</ele></trkpt>
        </trkseg></trk></gpx>
        """;

    private static Task<HttpResponseMessage> ImportAsync(HttpClient client, string? gpx, string? sport = "cycling", string? name = null) =>
        client.PostAsync(Path, new { gpx, sport, name });

    private static async Task<RouteOut> ImportedAsync(HttpClient client, string? gpx = null, string? name = null)
    {
        var response = await ImportAsync(client, gpx ?? Gpx(), name: name);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<RouteOut>(Token))!;
    }

    private static async Task<RouteOut[]> ListAsync(HttpClient client) => (await client.GetFromJsonAsync<RouteOut[]>(Path, Token))!;

    [Fact]
    public async Task A_route_is_imported_and_read_back()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await ImportAsync(user, Gpx());

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var route = (await response.Content.ReadFromJsonAsync<RouteOut>(Token))!;
        Assert.Equal($"{Path}/{route.Id}", response.Headers.Location?.ToString());
        Assert.Equal(("Synthetic tour", "cycling"), (route.Name, route.Sport));
        Assert.Equal(2224, route.Length_m, 1.0);
        Assert.Equal(50, route.Gain_m!.Value, 4.0);
        Assert.Equal(20, route.Loss_m!.Value, 4.0);
        Assert.Equal([[7.25, 45.5], [7.25, 45.51], [7.25, 45.52]], route.Coordinates!);
        Assert.Equal([600, 650, 630], route.Altitude_m!);
        Assert.Equal((0, route.Length_m), (route.Distance_m![0], route.Distance_m[2]));

        var read = (await user.GetFromJsonAsync<RouteOut>($"{Path}/{route.Id}", Token))!;
        Assert.Equal(route.Coordinates!, read.Coordinates!);
        Assert.Equal(route.Imported_at, read.Imported_at);
    }

    [Fact]
    public async Task The_list_has_the_latest_first_and_no_lines()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        Assert.Empty(await ListAsync(user));
        var first = await ImportedAsync(user);
        var second = await ImportedAsync(user);

        var list = await ListAsync(user);

        Assert.Equal([second.Id, first.Id], list.Select(r => r.Id));
        Assert.All(list, r => Assert.Null(r.Coordinates));
        Assert.Equal(first.Length_m, list[1].Length_m);
    }

    [Fact]
    public async Task The_name_is_the_one_given_or_that_of_the_file()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal("Mine", (await ImportedAsync(user, name: "  Mine ")).Name);
        Assert.Equal("Percorso", (await ImportedAsync(user, Gpx(null))).Name);
        Assert.Equal("Percorso", (await ImportedAsync(user, Gpx("  "))).Name);
        Assert.Equal(new string('a', 100), (await ImportedAsync(user, Gpx(new string('a', 101)))).Name);
        // A character of two units is never cut in half
        Assert.Equal(new string('a', 99), (await ImportedAsync(user, Gpx(new string('a', 99) + "🚴"))).Name);
        Assert.Equal("Two lines", (await ImportedAsync(user, Gpx("Two\nlines"))).Name);
    }

    [Theory]
    [InlineData(null, "cycling", null)]
    [InlineData("not a GPX", "cycling", null)]
    [InlineData("ok", null, null)]
    [InlineData("ok", "swimming", null)]
    [InlineData("ok", "cycling", "   ")]
    [InlineData("ok", "cycling", "101")]
    [InlineData("ok", "cycling", "a\0b")]
    public async Task A_bad_import_is_refused(string? gpx, string? sport, string? name)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await ImportAsync(user, gpx == "ok" ? Gpx() : gpx, sport, name == "101" ? new string('a', 101) : name);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Empty(await ListAsync(user));
    }

    [Fact]
    public async Task Absurd_altitudes_do_not_break_the_list()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var gpx = Gpx().Replace("600", "1e308", StringComparison.Ordinal).Replace("650", "1e308", StringComparison.Ordinal)
            .Replace("630", "-1e308", StringComparison.Ordinal);

        var route = await ImportedAsync(user, gpx);

        Assert.Null(route.Gain_m);
        Assert.Equal(route.Id, Assert.Single(await ListAsync(user)).Id);
    }

    [Fact]
    public async Task A_file_too_large_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        // Counted in bytes: each of these characters takes two
        var response = await ImportAsync(user, new string('è', GpxReader.MaxBytes / 2 + 1));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Empty(await ListAsync(user));
    }

    [Fact]
    public async Task A_route_is_changed_and_deleted()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var url = $"{Path}/{(await ImportedAsync(user)).Id}";

        var renamed = await user.SendApiAsync(HttpMethod.Patch, url, new { name = " Another " });
        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        var changed = (await (await user.SendApiAsync(HttpMethod.Patch, url, new { sport = "other" })).Content.ReadFromJsonAsync<RouteOut>(Token))!;
        Assert.Equal(("Another", "other"), (changed.Name, changed.Sport));

        foreach (var bad in new object[] { new { }, new { name = " " }, new { sport = "swimming" }, new { name = "a\0b" } })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.SendApiAsync(HttpMethod.Patch, url, bad)).StatusCode);
        }
        var read = (await user.GetFromJsonAsync<RouteOut>(url, Token))!;
        Assert.Equal(("Another", "other"), (read.Name, read.Sport));

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync(url, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Patch, url, new { name = "Gone" })).StatusCode);
    }

    [Theory]
    [InlineData("cycling", "gravel_cycling")]
    [InlineData("cross_country_skiing", "skate_skiing")]
    [InlineData("other", "trail_running")]
    [InlineData("hiking", null)]
    // Nothing chosen
    [InlineData("cycling", "")]
    public async Task A_route_can_have_a_type_of_its_sport(string sport, string? type)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var expected = type is "" ? null : type;

        var response = await user.PostAsync(Path, new { gpx = Gpx(), sport, type });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var route = (await response.Content.ReadFromJsonAsync<RouteOut>(Token))!;
        Assert.Equal((sport, expected), (route.Sport, route.Type));
        Assert.Equal(expected, Assert.Single(await ListAsync(user)).Type);
        Assert.Equal(2224, route.Length_m, 1.0);
    }

    [Theory]
    // Of another sport, of a sport without types, of none, not written as it is
    [InlineData("cycling", "skate_skiing")]
    [InlineData("hiking", "hiking")]
    [InlineData("other", "surfing")]
    [InlineData("cycling", "Road_Biking")]
    public async Task A_type_of_another_sport_is_refused(string sport, string type)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.PostAsync(Path, new { gpx = Gpx(), sport, type })).StatusCode);
        Assert.Empty(await ListAsync(user));
    }

    [Fact]
    public async Task The_type_is_changed_and_goes_away_with_its_sport()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var url = $"{Path}/{(await ImportedAsync(user)).Id}";
        async Task<string> ChangeAsync(object change)
        {
            var response = await user.SendApiAsync(HttpMethod.Patch, url, change);
            var route = (await user.GetFromJsonAsync<RouteOut>(url, Token))!;
            return $"{(int)response.StatusCode} {route.Sport} {route.Type ?? "-"}";
        }

        Assert.Equal("200 cycling road_biking", await ChangeAsync(new { type = "road_biking" }));
        Assert.Equal("200 cycling road_biking", await ChangeAsync(new { name = "Another" }));
        Assert.Equal("200 cycling road_biking", await ChangeAsync(new { sport = "cycling" }));
        Assert.Equal("422 cycling road_biking", await ChangeAsync(new { type = "skate_skiing" }));
        Assert.Equal("422 cycling road_biking", await ChangeAsync(new { sport = "other", type = "road_biking" }));
        Assert.Equal("200 cycling -", await ChangeAsync(new { type = "" }));
        Assert.Equal("200 other trail_running", await ChangeAsync(new { sport = "other", type = "trail_running" }));
        Assert.Equal("200 cycling -", await ChangeAsync(new { sport = "cycling" }));
        Assert.Equal(HttpStatusCode.NotFound,
            (await user.SendApiAsync(HttpMethod.Patch, $"{Path}/999999999", new { type = "road_biking" })).StatusCode);
    }

    [Fact]
    public async Task Nobody_reaches_the_route_of_another_person()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        var url = $"{Path}/{(await ImportedAsync(alice)).Id}";

        Assert.Empty(await ListAsync(bob));
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync(url, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.SendApiAsync(HttpMethod.Patch, url, new { name = "Taken" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.SendApiAsync(HttpMethod.Delete, url)).StatusCode);
        Assert.Equal("Synthetic tour", (await alice.GetFromJsonAsync<RouteOut>(url, Token))!.Name);

        // No WHERE clause: only the policy decides what is visible
        Assert.Equal(1, await VisibleRowsAsync(aliceId));
        Assert.Equal(0, await VisibleRowsAsync(bobId));
        Assert.Equal(0, await VisibleRowsAsync(null));
    }

    [Fact]
    public async Task Only_active_users_reach_the_routes()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        foreach (var (client, expected) in new[] { (anonymous, HttpStatusCode.Unauthorized), (pending, HttpStatusCode.Forbidden) })
        {
            Assert.Equal(expected, (await client.GetAsync(Path, Token)).StatusCode);
            Assert.Equal(expected, (await client.GetAsync($"{Path}/1", Token)).StatusCode);
            Assert.Equal(expected, (await ImportAsync(client, Gpx())).StatusCode);
            Assert.Equal(expected, (await client.SendApiAsync(HttpMethod.Patch, $"{Path}/1", new { name = "a" })).StatusCode);
            Assert.Equal(expected, (await client.SendApiAsync(HttpMethod.Delete, $"{Path}/1")).StatusCode);
        }
    }

    [Fact]
    public async Task Deleting_the_account_deletes_its_routes_only_and_disabling_it_keeps_them()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (deleted, deletedId) = await orchard.ActiveUserAsync();
        var (disabled, disabledId) = await orchard.ActiveUserAsync();
        await ImportedAsync(deleted);
        await ImportedAsync(disabled);

        await InTenantAsync(async s =>
        {
            var user = (OrchardCore.Users.Models.User)(await s.GetRequiredService<UserManager<IUser>>().FindByIdAsync(disabledId))!;
            await s.GetRequiredService<UserAdministration>().DisableAsync(user, disabledId);
        });
        await InTenantAsync(s => DeleteAccountAsync(s, deletedId));

        Assert.Equal(0, await VisibleRowsAsync(deletedId));
        Assert.Equal(1, await VisibleRowsAsync(disabledId));
    }

    [Fact]
    public async Task An_import_during_the_deletion_of_the_account_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        Task<HttpResponseMessage>? import = null;

        await InTenantAsync(async s =>
        {
            await DeleteAccountAsync(s, id);
            import = ImportAsync(user, Gpx());
            await Task.WhenAny(import, Task.Delay(TimeSpan.FromSeconds(2), Token));
            Assert.False(import.IsCompleted);
        });

        Assert.Equal(HttpStatusCode.Unauthorized, (await import!).StatusCode);
        Assert.Equal(0, await VisibleRowsAsync(id));
    }

    [Fact]
    public async Task Names_and_positions_never_reach_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var name = "Secret " + Guid.NewGuid().ToString("N");

        await ImportedAsync(user, Gpx(name, "45.4987123"));
        await ImportAsync(user, Gpx(name, "95.4987123"));
        await ImportAsync(user, Gpx(name, "45.4987123") + "broken");

        Assert.DoesNotContain(orchard.Logs.Lines, line =>
            line.Contains(name, StringComparison.Ordinal) || line.Contains("4987123", StringComparison.Ordinal));
    }

    private async Task InTenantAsync(Func<IServiceProvider, Task> work)
    {
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s => work(s.ServiceProvider));
    }

    private static async Task DeleteAccountAsync(IServiceProvider services, string id)
    {
        var users = services.GetRequiredService<UserManager<IUser>>();
        Assert.True((await users.DeleteAsync((await users.FindByIdAsync(id))!)).Succeeded);
    }

    private async Task<long> VisibleRowsAsync(string? userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        if (userId is not null)
        {
            await using var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn, tx);
            set.Parameters.AddWithValue(userId);
            await set.ExecuteNonQueryAsync(Token);
        }
        await using var count = new NpgsqlCommand($"SELECT count(*) FROM {Table}", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }
}
