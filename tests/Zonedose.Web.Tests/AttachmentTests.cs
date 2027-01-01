using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Users;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using Zonedose.Accounts.Services;
using Zonedose.Attachments;

namespace Zonedose.Web.Tests;

/// <summary>Photos and posts on activities and points of interest: seen by their owner only, and gone with what they are on.</summary>
[Collection(OrchardCollection.Name)]
public sealed class AttachmentTests(OrchardFixture orchard)
{
    private sealed record PhotoOut(long Id, string? Caption);

    private sealed record PostOut(long Id, string Url, string Title);

    private sealed record ListOut(PhotoOut[] Photos, PostOut[] Posts);

    private sealed record IdOut(long Id);

    private const string Path = "/api/attachments";
    private const string Url = "https://www.instagram.com/p/SYNTHETIC1/";

    private static readonly DateTime Day = new(2026, 9, 1, 6, 0, 0, DateTimeKind.Utc);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private string Photos => $"\"{orchard.ZonedoseTablePrefix}_zonedose_attachment_photos\"";

    private string Posts => $"\"{orchard.ZonedoseTablePrefix}_zonedose_attachment_posts\"";

    /// <summary>An activity of that person, without a track, or a point of interest: "activity/12", "poi/3".</summary>
    private async Task<string> TargetAsync(HttpClient client, string on) =>
        on == "poi" ? $"poi/{await PoiAsync(client)}" : $"activity/{(await ActivityAsync(client)).Id}";

    private static async Task<long> PoiAsync(HttpClient client)
    {
        var response = await client.PostAsync("/api/poi", new { name = "Synthetic pass", kind = "pass", lon = 7.25, lat = 45.5 });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<IdOut>(Token))!.Id;
    }

    private async Task<(long Id, string Key)> ActivityAsync(HttpClient client)
    {
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        var activity = FakeActivity.New(Day);
        // Two, so that one can go and Garmin still has a list
        orchard.Garmin.AddActivities(key, activity, FakeActivity.New(Day.AddDays(1)));
        await SyncAsync(client);
        return (activity.Id, key);
    }

    private static async Task SyncAsync(HttpClient client) =>
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);

    private static async Task<HttpResponseMessage> SendPhotoAsync(HttpClient client, string target, byte[] image)
    {
        var content = new ByteArrayContent(image);
        content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        var request = new HttpRequestMessage(HttpMethod.Post, $"{Path}/{target}/photos") { Content = content };
        request.Headers.Add("X-Requested-With", "XMLHttpRequest");
        return await client.SendAsync(request, Token);
    }

    private static async Task<long> PhotoAsync(HttpClient client, string target, byte[]? image = null)
    {
        var response = await SendPhotoAsync(client, target, image ?? TestImages.Jpeg(40, 30));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var photo = (await response.Content.ReadFromJsonAsync<PhotoOut>(Token))!;
        Assert.Null(photo.Caption);
        return photo.Id;
    }

    private static Task<HttpResponseMessage> SendPostAsync(HttpClient client, string target, string? url = Url, string? title = "Synthetic post") =>
        client.PostAsync($"{Path}/{target}/posts", new { url, title });

    private static async Task<PostOut> PostAsync(HttpClient client, string target)
    {
        var response = await SendPostAsync(client, target);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PostOut>(Token))!;
    }

    private static async Task<ListOut> ListAsync(HttpClient client, string target) =>
        (await client.GetFromJsonAsync<ListOut>($"{Path}/{target}", Token))!;

    private static Task<HttpResponseMessage> CaptionAsync(HttpClient client, long photo, string? caption) =>
        client.SendApiAsync(HttpMethod.Put, $"{Path}/photos/{photo}", new { caption });

    [Theory]
    [InlineData("activity")]
    [InlineData("poi")]
    public async Task Photos_and_posts_are_added_read_and_deleted(string on)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var target = await TargetAsync(user, on);
        var empty = await ListAsync(user, target);
        Assert.Empty(empty.Photos);
        Assert.Empty(empty.Posts);

        var first = await PhotoAsync(user, target);
        var second = await PhotoAsync(user, target);
        Assert.Equal(HttpStatusCode.NoContent, (await CaptionAsync(user, second, " Synthetic view ")).StatusCode);
        var response = await SendPostAsync(user, target, Url + "?igsh=who-shared", " Synthetic post ");
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var post = (await response.Content.ReadFromJsonAsync<PostOut>(Token))!;

        Assert.Equal((Url, "Synthetic post"), (post.Url, post.Title));
        var list = await ListAsync(user, target);
        Assert.Equal([new(first, null), new(second, "Synthetic view")], list.Photos);
        Assert.Equal([post], list.Posts);

        Assert.Equal(HttpStatusCode.NoContent, (await CaptionAsync(user, second, "  ")).StatusCode);
        Assert.Null((await ListAsync(user, target)).Photos[1].Caption);
        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, $"{Path}/photos/{first}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, $"{Path}/posts/{post.Id}")).StatusCode);
        list = await ListAsync(user, target);
        Assert.Equal([second], list.Photos.Select(p => p.Id));
        Assert.Empty(list.Posts);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"{Path}/photos/{first}", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, $"{Path}/photos/{first}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, $"{Path}/posts/{post.Id}")).StatusCode);
    }

    /// <summary>An activity and a point can have the same number: what is on one is not on the other.</summary>
    [Fact]
    public async Task What_is_on_a_point_is_not_on_the_activity_of_the_same_number()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var (activity, _) = await ActivityAsync(user);
        await AsAppAsync(id, $"""
            INSERT INTO "{orchard.ZonedoseTablePrefix}_zonedose_poi" (poi_id, user_id, name, kind, place, created_at) OVERRIDING SYSTEM VALUE
            VALUES ({activity}, '{id}', 'Synthetic', 'peak', ST_SetSRID(ST_MakePoint(7, 45), 4326), now()) RETURNING 1
            """);

        await PhotoAsync(user, $"poi/{activity}");

        Assert.Single((await ListAsync(user, $"poi/{activity}")).Photos);
        Assert.Empty((await ListAsync(user, $"activity/{activity}")).Photos);
    }

    [Fact]
    public async Task A_photo_is_reduced_private_and_revalidated()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var target = await TargetAsync(user, "poi");
        var photo = await PhotoAsync(user, target, TestImages.Png(2000, 1000, new Rgba32(255, 0, 0)));

        foreach (var (path, width, height) in new[] { ($"{Path}/photos/{photo}", 1600, 800), ($"{Path}/photos/{photo}/thumbnail", 320, 320) })
        {
            var response = await user.GetAsync(path, Token);
            Assert.Equal("image/jpeg", response.Content.Headers.ContentType!.MediaType);
            Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
            Assert.True(response.Headers.CacheControl is { Private: true, NoCache: true, Public: false });
            using var image = SixLabors.ImageSharp.Image.Load<Rgba32>(await response.Content.ReadAsByteArrayAsync(Token));
            Assert.Equal((width, height), (image.Width, image.Height));
            Assert.True(image[width / 2, height / 2] is { R: > 200, B: < 60 });

            var again = new HttpRequestMessage(HttpMethod.Get, path);
            again.Headers.IfNoneMatch.Add(response.Headers.ETag!);
            Assert.Equal(HttpStatusCode.NotModified, (await user.SendAsync(again, Token)).StatusCode);
        }
    }

    [Fact]
    public async Task What_is_stored_has_no_gps_position()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        await PhotoAsync(user, await TargetAsync(user, "poi"), TestImages.JpegWithGps(600, 400));

        foreach (var column in new[] { "image", "thumbnail" })
        {
            var stored = (byte[])(await AsAppAsync(id, $"SELECT {column} FROM {Photos}"))!;
            Assert.Null(Image.Identify(stored).Metadata.ExifProfile);
        }
    }

    [Theory]
    [InlineData("activity")]
    [InlineData("poi")]
    public async Task Nobody_reads_changes_or_adds_to_what_is_of_another_person(string on)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        var target = await TargetAsync(alice, on);
        // Shared, or public: the photos are not
        if (on == "poi")
        {
            await alice.SendApiAsync(HttpMethod.Put, $"/api/{target}", new { name = "Synthetic pass", kind = "pass", shared = true });
        }
        else
        {
            await alice.SendApiAsync(HttpMethod.Put, "/api/garmin/sharing", new { consent = true, default_visibility = "public" });
        }
        var photo = await PhotoAsync(alice, target);
        var post = await PostAsync(alice, target);

        HttpResponseMessage[] answers =
        [
            await bob.GetAsync($"{Path}/{target}", Token),
            await SendPhotoAsync(bob, target, TestImages.Jpeg(40, 30)),
            await SendPostAsync(bob, target),
            await bob.GetAsync($"{Path}/photos/{photo}", Token),
            await bob.GetAsync($"{Path}/photos/{photo}/thumbnail", Token),
            await CaptionAsync(bob, photo, "Taken"),
            await bob.SendApiAsync(HttpMethod.Delete, $"{Path}/photos/{photo}"),
            await bob.SendApiAsync(HttpMethod.Delete, $"{Path}/posts/{post.Id}"),
        ];

        Assert.All(answers, answer => Assert.Equal(HttpStatusCode.NotFound, answer.StatusCode));
        var list = await ListAsync(alice, target);
        Assert.Equal([new(photo, null)], list.Photos);
        Assert.Equal([post], list.Posts);
        // No WHERE clause: only the policy decides what is visible
        foreach (var table in new[] { Photos, Posts })
        {
            Assert.Equal(1L, await AsAppAsync(aliceId, $"SELECT count(*) FROM {table}"));
            Assert.Equal(0L, await AsAppAsync(bobId, $"SELECT count(*) FROM {table}"));
            Assert.Equal(0L, await AsAppAsync(null, $"SELECT count(*) FROM {table}"));
        }
        var error = await Assert.ThrowsAsync<PostgresException>(() => AsAppAsync(bobId,
            $"INSERT INTO {Posts} (user_id, {on}_id, url, title, created_at) VALUES ('{aliceId}', {target.Split('/')[1]}, 'u', 't', now()) RETURNING 1"));
        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
    }

    [Fact]
    public async Task They_go_with_the_point_they_are_on()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var (gone, kept) = (await TargetAsync(user, "poi"), await TargetAsync(user, "poi"));
        foreach (var target in new[] { gone, kept })
        {
            await PhotoAsync(user, target);
            await PostAsync(user, target);
        }

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, $"/api/{gone}")).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"{Path}/{gone}", Token)).StatusCode);
        Assert.Single((await ListAsync(user, kept)).Photos);
        Assert.Equal((1L, 1L), await RowsAsync(id));
    }

    [Fact]
    public async Task A_sync_keeps_them_and_they_go_with_an_activity_deleted_on_Garmin()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var (activity, key) = await ActivityAsync(user);
        await PhotoAsync(user, $"activity/{activity}");
        await PostAsync(user, $"activity/{activity}");

        orchard.Garmin.Replace(key, FakeActivity.New(Day, "Renamed") with { Id = activity });
        await SyncAsync(user);
        Assert.Equal((1L, 1L), await RowsAsync(id));

        orchard.Garmin.Remove(key, activity);
        await SyncAsync(user);
        Assert.Equal((0L, 0L), await RowsAsync(id));
    }

    [Fact]
    public async Task They_go_with_the_account_and_nothing_can_be_added_after()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var (other, otherId) = await orchard.ActiveUserAsync();
        foreach (var person in new[] { user, other })
        {
            foreach (var on in new[] { "activity", "poi" })
            {
                var target = await TargetAsync(person, on);
                await PhotoAsync(person, target);
                await PostAsync(person, target);
            }
        }

        await InTenantAsync(async s =>
        {
            var users = s.GetRequiredService<UserManager<IUser>>();
            Assert.True((await users.DeleteAsync((await users.FindByIdAsync(id))!)).Succeeded);
        });

        Assert.Equal((0L, 0L), await RowsAsync(id));
        Assert.Equal((2L, 2L), await RowsAsync(otherId));
        await InTenantAsync(async s =>
        {
            var store = s.GetRequiredService<AttachmentStore>();
            await Assert.ThrowsAsync<AccountDeletedException>(
                () => store.AddPhotoAsync(id, AttachedTo.Poi, 1, [1], [1], DateTimeOffset.UtcNow, Token));
            await Assert.ThrowsAsync<AccountDeletedException>(
                () => store.AddPostAsync(id, AttachedTo.Poi, 1, Url, "Synthetic", DateTimeOffset.UtcNow, Token));
        });
    }

    [Fact]
    public async Task There_is_a_most_for_each_activity_or_point_and_for_each_person()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var (full, other) = (await TargetAsync(user, "poi"), await TargetAsync(user, "poi"));
        await FillAsync(id, Photos, "image, thumbnail", "'\\x00', '\\x00'", full, 9);
        await FillAsync(id, Posts, "url, title", "'u', 't'", full, 9);

        await PhotoAsync(user, full);
        await PostAsync(user, full);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPhotoAsync(user, full, TestImages.Jpeg(40, 30))).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPostAsync(user, full)).StatusCode);

        // More on one point than the page allows: only to reach the limit of the person
        await FillAsync(id, Photos, "image, thumbnail", "'\\x00', '\\x00'", full, 289);
        await PhotoAsync(user, other);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPhotoAsync(user, other, TestImages.Jpeg(40, 30))).StatusCode);
        Assert.Equal((300L, 10L), await RowsAsync(id));
    }

    [Fact]
    public async Task Wrong_input_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var target = await TargetAsync(user, "poi");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPhotoAsync(user, target, "<svg/>"u8.ToArray())).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPhotoAsync(user, target, [])).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPhotoAsync(user, target, TestImages.Jpeg(2049, 10))).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await SendPhotoAsync(user, target, new byte[(2 * 1024 * 1024) + 1])).StatusCode);
        foreach (var (url, title) in new[] { (null, "a"), ("https://example.test/p/SYNTHETIC1/", "a"), (Url, null), (Url, "  "), (Url, new string('a', 101)), (Url, "a\nb") })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await SendPostAsync(user, target, url, title)).StatusCode);
        }
        Assert.Equal((0L, 0L), await RowsAsync(id));

        var photo = await PhotoAsync(user, target);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await CaptionAsync(user, photo, new string('a', 201))).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await CaptionAsync(user, photo, "a\nb")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await CaptionAsync(user, photo, new string('a', 200))).StatusCode);

        foreach (var missing in new[] { "route/1", "poi/0", "activity/0" })
        {
            Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"{Path}/{missing}", Token)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await SendPhotoAsync(user, missing, TestImages.Jpeg(40, 30))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await SendPostAsync(user, missing)).StatusCode);
        }
    }

    [Fact]
    public async Task Only_active_users_reach_them()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        foreach (var (client, expected) in new[] { (anonymous, HttpStatusCode.Unauthorized), (pending, HttpStatusCode.Forbidden) })
        {
            Assert.Equal(expected, (await client.GetAsync($"{Path}/poi/1", Token)).StatusCode);
            Assert.Equal(expected, (await SendPhotoAsync(client, "poi/1", TestImages.Jpeg(40, 30))).StatusCode);
            Assert.Equal(expected, (await SendPostAsync(client, "poi/1")).StatusCode);
            Assert.Equal(expected, (await client.GetAsync($"{Path}/photos/1", Token)).StatusCode);
            Assert.Equal(expected, (await client.GetAsync($"{Path}/photos/1/thumbnail", Token)).StatusCode);
            Assert.Equal(expected, (await CaptionAsync(client, 1, "a")).StatusCode);
            Assert.Equal(expected, (await client.SendApiAsync(HttpMethod.Delete, $"{Path}/photos/1")).StatusCode);
            Assert.Equal(expected, (await client.SendApiAsync(HttpMethod.Delete, $"{Path}/posts/1")).StatusCode);
        }
    }

    [Fact]
    public async Task Captions_titles_and_addresses_never_reach_the_logs()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var target = await TargetAsync(user, "poi");
        var secret = "Secret" + Guid.NewGuid().ToString("N");

        await CaptionAsync(user, await PhotoAsync(user, target), secret);
        Assert.Equal(HttpStatusCode.Created, (await SendPostAsync(user, target, $"https://www.instagram.com/p/{secret}/", secret)).StatusCode);
        await SendPostAsync(user, target, $"https://example.test/{secret}", secret);
        await SendPostAsync(user, "poi/0", $"https://www.instagram.com/p/{secret}/", secret);

        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains(secret, StringComparison.Ordinal));
    }

    private static Task<object?> FillAsync(string userId, string table, string columns, string values, string poi, int count) =>
        AsAppAsync(userId, $"""
            WITH added AS (
                INSERT INTO {table} (user_id, poi_id, {columns}, created_at)
                SELECT '{userId}', {poi.Split('/')[1]}, {values}, now() FROM generate_series(1, {count}) RETURNING 1)
            SELECT count(*) FROM added
            """);

    /// <summary>The person's photos and posts, as the migrator: row security hides nothing from the owner of the tables.</summary>
    private async Task<(long Photos, long Posts)> RowsAsync(string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"""
            SELECT (SELECT count(*) FROM {Photos} WHERE user_id = $1), (SELECT count(*) FROM {Posts} WHERE user_id = $1)
            """, conn);
        cmd.Parameters.AddWithValue(userId);
        await using var reader = await cmd.ExecuteReaderAsync(Token);
        await reader.ReadAsync(Token);
        return (reader.GetInt64(0), reader.GetInt64(1));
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
