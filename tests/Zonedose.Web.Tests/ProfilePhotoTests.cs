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

namespace Zonedose.Web.Tests;

/// <summary>The profile photo: who may set it, what is stored, who can see it.</summary>
[Collection(OrchardCollection.Name)]
public sealed class ProfilePhotoTests(OrchardFixture orchard)
{
    private sealed record Saved(string Version);

    private sealed record MeWithPhoto(string Id, string? Photo_version);

    private const string Path = "/api/profile/photo";
    private const int MaxBytes = 2 * 1024 * 1024;

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private string Table => $"\"{orchard.ZonedoseTablePrefix}_zonedose_profile_photos\"";

    private static async Task<HttpResponseMessage> PutAsync(HttpClient client, HttpContent content, string type = "image/jpeg")
    {
        content.Headers.ContentType = new MediaTypeHeaderValue(type);
        var request = new HttpRequestMessage(HttpMethod.Put, Path) { Content = content };
        request.Headers.Add("X-Requested-With", "XMLHttpRequest");
        return await client.SendAsync(request, Token);
    }

    private static async Task<string> SaveAsync(HttpClient client, byte[] image)
    {
        var response = await PutAsync(client, new ByteArrayContent(image));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<Saved>(Token))!.Version;
    }

    private static async Task<string?> VersionAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<MeWithPhoto>("/api/auth/me", Token))!.Photo_version;

    [Fact]
    public async Task Only_active_users_reach_the_photo()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        var image = TestImages.Jpeg(10, 10);

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await PutAsync(anonymous, new ByteArrayContent(image))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PutAsync(pending, new ByteArrayContent(image))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.SendApiAsync(HttpMethod.Delete, Path)).StatusCode);
    }

    [Fact]
    public async Task A_person_saves_reads_replaces_and_removes_the_photo()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        Assert.Null(await VersionAsync(user));
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync(Path, Token)).StatusCode);

        var first = await SaveAsync(user, TestImages.Png(400, 400, new Rgba32(255, 0, 0)));
        Assert.Equal(first, await VersionAsync(user));
        Assert.True(await CentreAsync(user) is { R: > 200, B: < 60 });

        // The clock stands still in the tests: the version changes all the same
        var second = await SaveAsync(user, TestImages.Png(400, 400, new Rgba32(0, 0, 255)));
        Assert.NotEqual(first, second);
        Assert.Equal(second, await VersionAsync(user));
        Assert.True(await CentreAsync(user) is { R: < 60, B: > 200 });

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, Path)).StatusCode);
        Assert.Null(await VersionAsync(user));
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, Path)).StatusCode);
    }

    [Fact]
    public async Task The_photo_is_private_and_revalidated()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        await SaveAsync(user, TestImages.Jpeg(400, 400));

        var response = await user.GetAsync(Path, Token);

        Assert.Equal("image/jpeg", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.True(response.Headers.CacheControl is { Private: true, NoCache: true, Public: false });
        var tag = response.Headers.ETag!;

        Assert.Equal(HttpStatusCode.NotModified, (await GetIfChangedAsync(user, tag)).StatusCode);
        await SaveAsync(user, TestImages.Jpeg(400, 400));
        Assert.Equal(HttpStatusCode.OK, (await GetIfChangedAsync(user, tag)).StatusCode);
    }

    [Fact]
    public async Task What_is_stored_has_no_gps_position()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        await SaveAsync(user, TestImages.JpegWithGps(600, 600));

        // The migrator owns the table, so RLS does not hide the row from it
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"SELECT image FROM {Table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(id);
        var stored = (byte[])(await cmd.ExecuteScalarAsync(Token))!;

        Assert.Null(Image.Identify(stored).Metadata.ExifProfile);
    }

    [Fact]
    public async Task A_file_that_is_not_a_photo_is_refused_and_the_earlier_photo_stays()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var version = await SaveAsync(user, TestImages.Jpeg(400, 400));

        // Declared as a JPEG: only the content counts
        var svg = await PutAsync(user, new StringContent("<svg xmlns=\"http://www.w3.org/2000/svg\"/>"));
        var empty = await PutAsync(user, new ByteArrayContent([]));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, svg.StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, empty.StatusCode);
        Assert.Equal(version, await VersionAsync(user));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Too_many_bytes_are_refused(bool lengthDeclared)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var bytes = new byte[MaxBytes + 1];

        var response = await PutAsync(user, lengthDeclared ? new ByteArrayContent(bytes) : new UnknownLengthContent(bytes));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }

    [Fact]
    public async Task The_app_role_sees_only_the_photo_of_the_user_set_in_the_transaction()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        var version = await SaveAsync(alice, TestImages.Jpeg(400, 400));
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync(Path, Token)).StatusCode);
        await SaveAsync(bob, TestImages.Jpeg(400, 400));

        // No WHERE clause: only the policy decides what is visible
        Assert.Equal(1, await VisibleRowsAsync(aliceId));
        Assert.Equal(1, await VisibleRowsAsync(bobId));
        Assert.Equal(0, await VisibleRowsAsync("someone-else"));
        Assert.Equal(0, await VisibleRowsAsync(null));

        await bob.SendApiAsync(HttpMethod.Delete, Path);
        Assert.Equal(version, await VersionAsync(alice));
    }

    [Fact]
    public async Task The_app_role_cannot_write_a_photo_for_another_user()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        await SetUserAsync(conn, "mallory");
        await using var insert = new NpgsqlCommand(
            $"INSERT INTO {Table} (user_id, image, version, updated_at) VALUES ('victim', '\\x00', 'v', now())", conn, tx);

        var error = await Assert.ThrowsAsync<PostgresException>(() => insert.ExecuteNonQueryAsync(Token));
        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
    }

    [Fact]
    public async Task Deleting_the_account_deletes_the_photo()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        await SaveAsync(user, TestImages.Jpeg(400, 400));
        Assert.Equal(1, await VisibleRowsAsync(id));

        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(async s =>
        {
            var users = s.ServiceProvider.GetRequiredService<UserManager<IUser>>();
            Assert.True((await users.DeleteAsync((await users.FindByIdAsync(id))!)).Succeeded);
        });

        Assert.Equal(0, await VisibleRowsAsync(id));
    }

    private static async Task<Rgba32> CentreAsync(HttpClient client)
    {
        using var image = Image.Load<Rgba32>(await client.GetByteArrayAsync(Path, Token));
        return image[image.Width / 2, image.Height / 2];
    }

    private static Task<HttpResponseMessage> GetIfChangedAsync(HttpClient client, EntityTagHeaderValue tag)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, Path);
        request.Headers.IfNoneMatch.Add(tag);
        return client.SendAsync(request, Token);
    }

    private async Task<long> VisibleRowsAsync(string? userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        if (userId is not null)
        {
            await SetUserAsync(conn, userId);
        }
        await using var count = new NpgsqlCommand($"SELECT count(*) FROM {Table}", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }

    private static async Task SetUserAsync(NpgsqlConnection conn, string userId)
    {
        await using var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn);
        set.Parameters.AddWithValue(userId);
        await set.ExecuteNonQueryAsync(Token);
    }

    /// <summary>A body sent in chunks, with no Content-Length to check first.</summary>
    private sealed class UnknownLengthContent(byte[] bytes) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            stream.WriteAsync(bytes).AsTask();

        protected override bool TryComputeLength(out long length)
        {
            length = 0;
            return false;
        }
    }
}
