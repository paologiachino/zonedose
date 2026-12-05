using System.Net;
using System.Net.Http.Json;
using System.Text;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>The personal Garmin key: who may set it, how it is stored, who can see it.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminKeyTests(OrchardFixture orchard)
{
    private sealed record KeyStatus(bool Connected, DateTimeOffset? Created_at, DateTimeOffset? Updated_at, DateTimeOffset? Last_sync_at, string? Last_sync_error);

    private const string Path = "/api/garmin/key";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    /// <summary>Synthetic, shaped like a long random token, valid on the fake Garmin; never a real key.</summary>
    private string NewKey() => orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N"));

    private string Table => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_keys\"";

    [Fact]
    public async Task Only_active_users_reach_the_key()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.SendApiAsync(HttpMethod.Put, Path, new { api_key = NewKey() })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.SendApiAsync(HttpMethod.Delete, Path)).StatusCode);
    }

    [Fact]
    public async Task A_user_saves_replaces_and_deletes_the_key_without_ever_reading_it_back()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var key = NewKey();

        Assert.False((await user.GetFromJsonAsync<KeyStatus>(Path, Token))!.Connected);

        var saved = await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = $"  {key}\n" });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var body = await saved.Content.ReadAsStringAsync(Token);
        Assert.DoesNotContain(key, body, StringComparison.Ordinal);
        var first = (await user.GetFromJsonAsync<KeyStatus>(Path, Token))!;
        Assert.True(first.Connected);
        Assert.NotNull(first.Created_at);

        // A new key replaces the old one: same creation time, later update
        orchard.Clock.Advance(TimeSpan.FromMinutes(5));
        Assert.Equal(HttpStatusCode.OK, (await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = NewKey() })).StatusCode);
        var second = (await user.GetFromJsonAsync<KeyStatus>(Path, Token))!;
        Assert.Equal(first.Created_at, second.Created_at);
        Assert.True(second.Updated_at > first.Updated_at);

        Assert.Equal(HttpStatusCode.NoContent, (await user.SendApiAsync(HttpMethod.Delete, Path)).StatusCode);
        Assert.False((await user.GetFromJsonAsync<KeyStatus>(Path, Token))!.Connected);
        Assert.Equal(HttpStatusCode.NotFound, (await user.SendApiAsync(HttpMethod.Delete, Path)).StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("two words")]
    [InlineData(null)]
    public async Task Something_that_cannot_be_a_key_is_refused(string? apiKey)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = apiKey });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.False((await user.GetFromJsonAsync<KeyStatus>(Path, Token))!.Connected);
    }

    [Fact]
    public async Task A_key_longer_than_any_garmin_key_is_refused()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();

        var response = await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = new string('k', 1025) });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    [Fact]
    public async Task The_key_is_stored_encrypted_and_never_logged()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id) = await orchard.ActiveUserAsync();
        var key = NewKey();
        Assert.Equal(HttpStatusCode.OK, (await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = key })).StatusCode);

        // The migrator owns the table, so RLS does not hide the row from it
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"SELECT api_key FROM {Table} WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(id);
        var stored = (byte[])(await cmd.ExecuteScalarAsync(Token))!;

        Assert.DoesNotContain(key, Encoding.UTF8.GetString(stored), StringComparison.Ordinal);
        Assert.DoesNotContain(key, Encoding.Latin1.GetString(stored), StringComparison.Ordinal);
        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains(key, StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_app_role_sees_only_the_row_of_the_user_set_in_the_transaction()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, aliceId) = await orchard.ActiveUserAsync();
        var (bob, bobId) = await orchard.ActiveUserAsync();
        await alice.SendApiAsync(HttpMethod.Put, Path, new { api_key = NewKey() });
        await bob.SendApiAsync(HttpMethod.Put, Path, new { api_key = NewKey() });

        // No WHERE clause: only the policy decides what is visible
        Assert.Equal(1, await VisibleRowsAsync(aliceId));
        Assert.Equal(1, await VisibleRowsAsync(bobId));
        Assert.Equal(0, await VisibleRowsAsync("someone-else"));
        Assert.Equal(0, await VisibleRowsAsync(null));

        // Bob deleting his key leaves Alice's in place
        await bob.SendApiAsync(HttpMethod.Delete, Path);
        Assert.True((await alice.GetFromJsonAsync<KeyStatus>(Path, Token))!.Connected);
    }

    [Fact]
    public async Task The_app_role_cannot_write_a_row_for_another_user()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var tx = await conn.BeginTransactionAsync(Token);
        await using (var set = new NpgsqlCommand("SELECT set_config('zonedose.user_id', 'mallory', true)", conn, tx))
        {
            await set.ExecuteNonQueryAsync(Token);
        }
        await using var insert = new NpgsqlCommand(
            $"INSERT INTO {Table} (user_id, api_key, created_at, updated_at) VALUES ('victim', '\\x00', now(), now())", conn, tx);

        var error = await Assert.ThrowsAsync<PostgresException>(() => insert.ExecuteNonQueryAsync(Token));
        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
    }

    [Fact]
    public async Task A_key_garmin_refuses_is_not_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var unknown = "test-garmin-unknown-" + Guid.NewGuid().ToString("N");

        var response = await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = unknown });

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.False((await user.GetFromJsonAsync<KeyStatus>(Path, Token))!.Connected);
        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains(unknown, StringComparison.Ordinal));
    }

    [Fact]
    public async Task Nothing_is_saved_while_garmin_cannot_check_the_key()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        var key = NewKey();

        orchard.Garmin.Down = true;
        HttpResponseMessage response;
        try
        {
            response = await user.SendApiAsync(HttpMethod.Put, Path, new { api_key = key });
        }
        finally
        {
            orchard.Garmin.Down = false;
        }

        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.False((await user.GetFromJsonAsync<KeyStatus>(Path, Token))!.Connected);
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
