using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Users;
using OrchardCore.Users.Models;
using Zonedose.Accounts.Services;

namespace Zonedose.Web.Tests;

/// <summary>Points of interest through the API: private when born, shared one by one without their note.</summary>
[Collection(OrchardCollection.Name)]
public sealed class PoiTests(OrchardFixture orchard)
{
    private sealed record PoiOut(long Id, string Name, string Kind, string? Note, double Lon, double Lat, double? Altitude_m, string? Osm_ref, bool Shared);

    private sealed record SharedOut(long Id, string Name, string Kind, double Lon, double Lat, double? Altitude_m, string? Owner);

    private const string Path = "/api/poi";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private string Table => $"\"{orchard.ZonedoseTablePrefix}_zonedose_poi\"";

    private string SharedFunction => $"\"{orchard.ZonedoseTablePrefix}_zonedose_shared_poi\"()";

    private static Task<HttpResponseMessage> AddAsync(
        HttpClient client, string? name = "Synthetic hut", string? kind = "hut", string? note = null, double? lon = 7.25, double? lat = 45.5,
        double? altitude_m = 2580.5, string? osm_ref = null) =>
        client.PostAsync(Path, new { name, kind, note, lon, lat, altitude_m, osm_ref });

    private static async Task<PoiOut> AddedAsync(HttpClient client, string name = "Synthetic hut", string? note = null, string? osmRef = null)
    {
        var response = await AddAsync(client, name, note: note, osm_ref: osmRef);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PoiOut>(Token))!;
    }

    private static Task<HttpResponseMessage> ChangeAsync(HttpClient client, PoiOut poi, bool shared) =>
        client.SendApiAsync(HttpMethod.Put, $"{Path}/{poi.Id}", new { name = poi.Name, kind = poi.Kind, note = poi.Note, shared });

    private static async Task<PoiOut[]> ListAsync(HttpClient client) => (await client.GetFromJsonAsync<PoiOut[]>(Path, Token))!;

    /// <summary>Those of the other tests are there too: only the ones asked for.</summary>
    private static async Task<SharedOut[]> SharedAsync(HttpClient client, params PoiOut[] among) =>
        [.. (await client.GetFromJsonAsync<SharedOut[]>($"{Path}/shared", Token))!.Where(s => among.Any(p => p.Id == s.Id))];

    [Fact]
    public async Task A_poi_is_saved_private()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        Assert.Empty(await ListAsync(user));

        // Whatever the body says of it: sharing is a choice of its own
        var response = await user.PostAsync(Path, new { name = " Synthetic hut ", kind = "hut", note = " Good soup\nand a view ", lon = 7.25, lat = 45.5, altitude_m = 2580.5, osm_ref = "node/12", shared = true });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var poi = (await response.Content.ReadFromJsonAsync<PoiOut>(Token))!;
        Assert.Equal(new PoiOut(poi.Id, "Synthetic hut", "hut", "Good soup\nand a view", 7.25, 45.5, 2580.5, "node/12", false), poi);
        Assert.Equal(poi, Assert.Single(await ListAsync(user)));

        var bare = (await (await AddAsync(user, kind: "destination", note: "  ", altitude_m: null)).Content.ReadFromJsonAsync<PoiOut>(Token))!;
        Assert.Equal((null, null, null, false), (bare.Note, bare.Altitude_m, bare.Osm_ref, bare.Shared));
    }

    [Fact]
    public async Task The_same_place_of_OpenStreetMap_is_saved_once()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _) = await orchard.ActiveUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var first = await AddedAsync(alice, "First", osmRef: "way/34");

        var again = await AddAsync(alice, "Second", osm_ref: "way/34");

        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(first, await again.Content.ReadFromJsonAsync<PoiOut>(Token));
        Assert.Single(await ListAsync(alice));
        // Each person has their own, and places not of OpenStreetMap can be equal
        await AddedAsync(bob, osmRef: "way/34");
        await AddedAsync(bob);
        await AddedAsync(bob);
        Assert.Equal(3, (await ListAsync(bob)).Length);
    }

    [Fact]
    public async Task It_can_be_changed_and_deleted()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var poi = await AddedAsync(user, note: "Old");
        var url = $"{Path}/{poi.Id}";

        var response = await user.SendApiAsync(HttpMethod.Put, url, new { name = " Another ", kind = "peak", shared = true });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var expected = poi with { Name = "Another", Kind = "peak", Note = null, Shared = true };
        Assert.Equal(expected, await response.Content.ReadFromJsonAsync<PoiOut>(Token));
        foreach (var bad in new object[]
        {
            new { }, new { name = "a", kind = "peak" }, new { name = " ", kind = "peak", shared = false }, new { name = "a", kind = "shop", shared = false },
            new { name = "a", kind = "peak", note = new string('a', 1001), shared = false },
        })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await user.SendApiAsync(HttpMethod.Put, url, bad)).StatusCode);
        }
        Assert.Equal(expected, Assert.Single(await ListAsync(user)));

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, url)).StatusCode);
        Assert.Empty(await ListAsync(user));
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ChangeAsync(user, poi, shared: false)).StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Nobody_changes_the_poi_of_another_person(bool shared)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _) = await orchard.ActiveUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var poi = await AddedAsync(alice, note: "Mine");
        await ChangeAsync(alice, poi, shared);

        Assert.Empty(await ListAsync(bob));
        Assert.Equal(HttpStatusCode.NotFound, (await ChangeAsync(bob, poi with { Name = "Taken" }, shared: true)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.SendApiAsync(HttpMethod.Delete, $"{Path}/{poi.Id}")).StatusCode);

        Assert.Equal(poi with { Shared = shared }, Assert.Single(await ListAsync(alice)));
    }

    [Fact]
    public async Task A_shared_one_is_seen_by_the_others_without_its_note_until_taken_back()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var google = GoogleUser.New();
        var (alice, _) = await orchard.ActiveUserAsync(google);
        var (bob, _) = await orchard.ActiveUserAsync();
        var secret = "Secret " + Guid.NewGuid().ToString("N");
        var poi = await AddedAsync(alice, note: secret);
        var kept = await AddedAsync(alice, "Not shared");
        Assert.Empty(await SharedAsync(bob, poi, kept));

        await ChangeAsync(alice, poi, shared: true);

        var seen = Assert.Single(await SharedAsync(bob, poi, kept));
        var owner = (await alice.MeAsync())!.Display_name;
        Assert.NotNull(owner);
        Assert.Equal(new SharedOut(poi.Id, poi.Name, poi.Kind, poi.Lon, poi.Lat, poi.Altitude_m, owner), seen);
        Assert.DoesNotContain(secret, await bob.GetStringAsync($"{Path}/shared", Token), StringComparison.Ordinal);
        // One's own are in one's own list only
        Assert.Empty(await SharedAsync(alice, poi, kept));

        await ChangeAsync(alice, poi, shared: false);
        Assert.Empty(await SharedAsync(bob, poi, kept));
    }

    [Fact]
    public async Task A_home_is_never_shared()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _) = await orchard.ActiveUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var added = await AddAsync(alice, "Synthetic home", "home");
        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        var home = (await added.Content.ReadFromJsonAsync<PoiOut>(Token))!;

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await ChangeAsync(alice, home, shared: true)).StatusCode);
        // Nor by calling home one that is shared already: it is taken back with the same change
        var poi = await AddedAsync(alice);
        await ChangeAsync(alice, poi, shared: true);
        var asHome = poi with { Kind = "home" };
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await ChangeAsync(alice, asHome, shared: true)).StatusCode);
        Assert.Equal("hut", Assert.Single(await SharedAsync(bob, home, poi)).Kind);
        Assert.Equal(HttpStatusCode.OK, (await ChangeAsync(alice, asHome, shared: false)).StatusCode);
        Assert.Empty(await SharedAsync(bob, home, poi));
    }

    [Fact]
    public async Task Those_of_a_disabled_account_are_hidden_and_those_of_a_deleted_one_are_gone()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (disabled, disabledId) = await orchard.ActiveUserAsync();
        var (deleted, deletedId) = await orchard.ActiveUserAsync();
        var (other, _) = await orchard.ActiveUserAsync();
        var (hidden, gone) = (await AddedAsync(disabled), await AddedAsync(deleted));
        await ChangeAsync(disabled, hidden, shared: true);
        await ChangeAsync(deleted, gone, shared: true);
        Assert.Equal(2, (await SharedAsync(other, hidden, gone)).Length);

        await InTenantAsync(async s =>
        {
            var user = (User)(await s.GetRequiredService<UserManager<IUser>>().FindByIdAsync(disabledId))!;
            await s.GetRequiredService<UserAdministration>().DisableAsync(user, disabledId);
        });
        await InTenantAsync(async s =>
        {
            var users = s.GetRequiredService<UserManager<IUser>>();
            Assert.True((await users.DeleteAsync((await users.FindByIdAsync(deletedId))!)).Succeeded);
        });

        Assert.Empty(await SharedAsync(other, hidden, gone));
        Assert.Equal(1L, await AsAppAsync(disabledId, $"SELECT count(*) FROM {Table}"));
        Assert.Equal(0L, await AsAppAsync(deletedId, $"SELECT count(*) FROM {Table}"));
        Assert.Equal(0L, await AsAppAsync(null, $"SELECT count(*) FROM {SharedFunction} WHERE poi_id = {gone.Id}"));
    }

    [Fact]
    public async Task Row_security_covers_the_table_and_the_function_has_no_notes()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (_, bobId) = await orchard.ActiveUserAsync();
        var poi = await AddedAsync(alice, note: "Mine");
        var kept = await AddedAsync(alice);
        await ChangeAsync(alice, poi, shared: true);

        // No WHERE clause: only the policy decides what is visible, shared or not
        Assert.Equal(2L, await AsAppAsync(aliceId, $"SELECT count(*) FROM {Table}"));
        Assert.Equal(0L, await AsAppAsync(bobId, $"SELECT count(*) FROM {Table}"));
        Assert.Equal(0L, await AsAppAsync(null, $"SELECT count(*) FROM {Table}"));
        Assert.Equal(0L, await AsAppAsync(bobId, $"WITH c AS (UPDATE {Table} SET name = 'Taken' RETURNING 1) SELECT count(*) FROM c"));

        Assert.Equal(1L, await AsAppAsync(bobId, $"SELECT count(*) FROM {SharedFunction} WHERE poi_id IN ({poi.Id}, {kept.Id})"));
        Assert.Equal("altitude_m,kind,latitude,longitude,name,poi_id,user_id", await AsAppAsync(bobId, $"""
            SELECT string_agg(key, ',' ORDER BY key) FROM {SharedFunction} s, json_object_keys(row_to_json(s)) key WHERE s.poi_id = {poi.Id}
            """));
    }

    [Fact]
    public async Task A_place_can_be_of_every_kind()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        string[] kinds = ["destination", "home", "hut", "pass", "peak", "lake", "viewpoint"];

        foreach (var kind in kinds)
        {
            Assert.Equal(HttpStatusCode.Created, (await AddAsync(user, kind: kind)).StatusCode);
        }

        Assert.Equal(kinds.Order(), (await ListAsync(user)).Select(p => p.Kind).Order());
    }

    [Theory]
    [InlineData(null, "hut", 7.25, 45.5, 100.0, null)]
    [InlineData("  ", "hut", 7.25, 45.5, 100.0, null)]
    [InlineData("101", "hut", 7.25, 45.5, 100.0, null)]
    [InlineData("a\nb", "hut", 7.25, 45.5, 100.0, null)]
    [InlineData("a", null, 7.25, 45.5, 100.0, null)]
    [InlineData("a", "Hut", 7.25, 45.5, 100.0, null)]
    [InlineData("a", "hut", null, 45.5, 100.0, null)]
    [InlineData("a", "hut", 7.25, null, 100.0, null)]
    [InlineData("a", "hut", 180.1, 45.5, 100.0, null)]
    [InlineData("a", "hut", 7.25, -90.1, 100.0, null)]
    [InlineData("a", "hut", 7.25, 45.5, 9001.0, null)]
    [InlineData("a", "hut", 7.25, 45.5, 100.0, "12")]
    [InlineData("a", "hut", 7.25, 45.5, 100.0, "node/x")]
    [InlineData("a", "hut", 7.25, 45.5, 100.0, "node/123456789012345678901")]
    public async Task Wrong_input_is_refused(string? name, string? kind, double? lon, double? lat, double? altitude, string? osmRef)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await AddAsync(user, name == "101" ? new string('a', 101) : name, kind, null, lon, lat, altitude, osmRef);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Empty(await ListAsync(user));
    }

    [Theory]
    [InlineData("a\0b")]
    [InlineData("1001")]
    public async Task A_wrong_note_is_refused(string note)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await AddAsync(user, note: note == "1001" ? new string('a', 1001) : note)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await AddAsync(user, new string('a', 100), note: new string('a', 1000))).StatusCode);
    }

    [Fact]
    public async Task There_is_a_most_for_each_person()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var saved = await AddedAsync(user, osmRef: "node/1");
        await AsAppAsync(id, $"""
            WITH added AS (
                INSERT INTO {Table} (user_id, name, kind, place, created_at)
                SELECT '{id}', 'Synthetic', 'peak', ST_SetSRID(ST_MakePoint(7, 45), 4326), now() FROM generate_series(1, 998) RETURNING 1)
            SELECT count(*) FROM added
            """);

        Assert.Equal(HttpStatusCode.Created, (await AddAsync(user)).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await AddAsync(user)).StatusCode);
        // One already there is not one more
        Assert.Equal(HttpStatusCode.OK, (await AddAsync(user, osm_ref: saved.Osm_ref)).StatusCode);
        Assert.Equal(1000, (await ListAsync(user)).Length);
    }

    [Fact]
    public async Task Only_active_users_reach_them()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        foreach (var (client, expected) in new[] { (anonymous, HttpStatusCode.Unauthorized), (pending, HttpStatusCode.Forbidden) })
        {
            Assert.Equal(expected, (await client.GetAsync(Path, Token)).StatusCode);
            Assert.Equal(expected, (await client.GetAsync($"{Path}/shared", Token)).StatusCode);
            Assert.Equal(expected, (await AddAsync(client)).StatusCode);
            Assert.Equal(expected, (await client.SendApiAsync(HttpMethod.Put, $"{Path}/1", new { name = "a", kind = "hut", shared = false })).StatusCode);
            Assert.Equal(expected, (await client.SendApiAsync(HttpMethod.Delete, $"{Path}/1")).StatusCode);
        }
    }

    [Fact]
    public async Task Names_notes_and_places_never_reach_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var secret = "Secret " + Guid.NewGuid().ToString("N");

        Assert.Equal(HttpStatusCode.Created, (await AddAsync(user, secret, note: secret, lat: 45.4987123)).StatusCode);
        await AddAsync(user, secret, "shop", secret, lat: 45.4987123);
        await AddAsync(user, secret, note: secret, lat: 95.4987123);

        Assert.DoesNotContain(orchard.Logs.Lines, line =>
            line.Contains(secret, StringComparison.Ordinal) || line.Contains("4987123", StringComparison.Ordinal));
    }

    private async Task InTenantAsync(Func<IServiceProvider, Task> work)
    {
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s => work(s.ServiceProvider));
    }

    /// <summary>The one value of a statement run with the app role, with that user set or none.</summary>
    private static async Task<object?> AsAppAsync(string? userId, string sql)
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
        await using var cmd = new NpgsqlCommand(sql, conn, tx);
        var value = await cmd.ExecuteScalarAsync(Token);
        await tx.CommitAsync(Token);
        return value;
    }
}
