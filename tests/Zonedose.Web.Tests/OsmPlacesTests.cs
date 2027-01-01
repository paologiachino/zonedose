using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using OrchardCore.BackgroundTasks;
using OrchardCore.Environment.Shell;
using Zonedose.Places.OpenStreetMap;

namespace Zonedose.Web.Tests;

/// <summary>The copy of the OpenStreetMap places: what it takes, when it is renewed, what it survives.</summary>
[Collection(OrchardCollection.Name)]
public sealed class OsmPlacesTests(OrchardFixture orchard) : IAsyncLifetime
{
    private const string Path = "/api/places";

    private static readonly string Hut = Node(1, """{"tourism":"alpine_hut","name":"Synthetic hut","ele":"2580"}""");
    private static readonly string Peak = Node(2, """{"natural":"peak","name":"Synthetic peak"}""");

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private string Table => $"\"{orchard.ZonedoseTablePrefix}_zonedose_places\"";

    /// <summary>Its own, to let a month pass without ending everybody's session.</summary>
    private readonly FakeTimeProvider _clock = new(DateTimeOffset.UtcNow);

    private static string Node(long id, string tags) => $$"""{"type":"node","id":{{id}},"lat":45.5,"lon":7.25,"tags":{{tags}}}""";

    public async ValueTask InitializeAsync()
    {
        if (!OrchardFixture.Skip)
        {
            await ExecuteAsync($"DELETE FROM {Table}");
            orchard.Places.Requests.Clear();
            // Orchard loads a tenant at its first request
            await orchard.ClientFor(OrchardFixture.SiteHost).GetAsync("/api/health", Token);
        }
    }

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    /// <summary>As the task does, in a tenant that has just started.</summary>
    private Task<bool> RenewAsync(params string[] elements) => RenewAsync(() => FakePlaces.Elements(elements));

    private async Task<bool> RenewAsync(Func<HttpResponseMessage> answer)
    {
        var renewed = false;
        await WithCopyAsync(async copy => renewed = await copy.RenewAsync(Token), answer);
        return renewed;
    }

    private async Task WithCopyAsync(Func<PlaceCopy, Task> work, Func<HttpResponseMessage> answer)
    {
        orchard.Places.Answer = answer;
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s => work(ActivatorUtilities.CreateInstance<PlaceCopy>(s.ServiceProvider, _clock)));
    }

    private async Task<JsonElement[][]> PlacesAsync()
    {
        var (user, _) = await orchard.ActiveUserAsync();
        var response = await user.GetAsync(Path, Token);
        return response.StatusCode == HttpStatusCode.NoContent
            ? []
            : (await response.Content.ReadFromJsonAsync<Dictionary<string, JsonElement[][]>>(Token))!["places"];
    }

    private async Task<string[]> NamesAsync() => [.. (await PlacesAsync()).Select(p => p[2].GetString()!).Order(StringComparer.Ordinal)];

    [Fact]
    public async Task The_kinds_are_those_of_the_design()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);

        Assert.True(await RenewAsync(
            Hut,
            Peak,
            Node(3, """{"tourism":"wilderness_hut","name":"Bivouac"}"""),
            Node(4, """{"natural":"saddle","mountain_pass":"yes","name":"Saddle and pass"}"""),
            Node(4, """{"natural":"saddle","mountain_pass":"yes","name":"Saddle and pass"}"""),
            Node(5, """{"mountain_pass":"yes","name":"Pass"}"""),
            """{"type":"way","id":3,"center":{"lat":45.6,"lon":7.123456789},"tags":{"natural":"water","water":"lake","name":" Lake\t"}}""",
            // No name, no place, a name no one could save, nothing we asked for
            Node(6, """{"natural":"peak"}"""),
            Node(7, """{"natural":"peak","name":"  "}"""),
            Node(8, $$"""{"natural":"peak","name":"{{new string('a', 101)}}"}"""),
            """{"type":"way","id":9,"tags":{"natural":"peak","name":"Nowhere"}}""",
            """{"type":"node","id":10,"lat":95,"lon":7,"tags":{"natural":"peak","name":"Off the Earth"}}""",
            """{"type":"node","id":11,"lat":45,"lon":7}""",
            Node(12, """{"natural":"water","name":"Pond"}""")));

        Assert.Equal(
            [
                "[\"node/1\",\"hut\",\"Synthetic hut\",7.25,45.5,2580]",
                "[\"node/2\",\"peak\",\"Synthetic peak\",7.25,45.5,null]",
                "[\"node/3\",\"hut\",\"Bivouac\",7.25,45.5,null]",
                "[\"node/4\",\"pass\",\"Saddle and pass\",7.25,45.5,null]",
                "[\"node/5\",\"pass\",\"Pass\",7.25,45.5,null]",
                // About one metre
                "[\"way/3\",\"lake\",\"Lake\",7.12346,45.6,null]",
            ],
            (await PlacesAsync()).Select(p => JsonSerializer.Serialize(p)).Order(StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("2580", 2580.0)]
    [InlineData("2580.5", 2580.5)]
    [InlineData("2580 m", 2580.0)]
    [InlineData("2580m", 2580.0)]
    [InlineData("about 2500", null)]
    [InlineData("2.580,5", null)]
    [InlineData("99999", null)]
    [InlineData("1e999", null)]
    [InlineData("", null)]
    public void An_altitude_is_a_number_or_nothing(string written, double? expected) =>
        Assert.Equal(expected, OverpassClient.Altitude(written));

    [Fact]
    public async Task The_question_names_only_area_and_kinds()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);

        await RenewAsync(Hut);

        var request = Assert.Single(orchard.Places.Requests);
        Assert.Equal(("POST", "http://places.test/api/interpreter"), (request.Method, request.Url));
        Assert.StartsWith("data=[out:json]", request.Body, StringComparison.Ordinal);
        Assert.Contains("(44.0,6.6,46.6,9.3)", request.Body, StringComparison.Ordinal);
        Assert.Equal(["Accept", "User-Agent"], request.Headers.Keys.Order(StringComparer.Ordinal));
        Assert.DoesNotContain("zonedose", request.Body + string.Concat(request.Headers.Values), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task A_new_copy_takes_the_place_of_the_old_and_not_of_what_people_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        await RenewAsync(Hut, Peak);
        await user.PostAsync("/api/poi", new { name = "Mine", kind = "peak", lon = 7.25, lat = 45.5, osm_ref = "node/2" });

        _clock.Advance(TimeSpan.FromDays(31));
        Assert.True(await RenewAsync(Hut.Replace("Synthetic", "Renamed", StringComparison.Ordinal)));

        Assert.Equal(["Renamed hut"], await NamesAsync());
        Assert.Contains("node/2", await user.GetStringAsync("/api/poi", Token), StringComparison.Ordinal);
    }

    public static TheoryData<string> Failures => ["429", "504", "html", "remark", "half", "none", "list", "large", "network"];

    [Theory]
    [MemberData(nameof(Failures))]
    public async Task The_old_copy_stays_when_the_new_one_is_not_good(string failure)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        Assert.True(await RenewAsync(Hut, Peak, Node(3, """{"natural":"peak","name":"Third"}""")));
        _clock.Advance(TimeSpan.FromDays(31));

        Assert.False(await RenewAsync(() => failure switch
        {
            "429" => FakePlaces.Text("Too many", HttpStatusCode.TooManyRequests),
            "504" => FakePlaces.Text("Busy", HttpStatusCode.GatewayTimeout),
            "html" => FakePlaces.Text("<html>Busy</html>", type: "text/html"),
            // Overpass answers 200 with what it had when it gave up
            "remark" => FakePlaces.Text($$"""{"elements":[{{Hut}},{{Peak}}],"remark":"runtime error: Query timed out"}"""),
            "half" => FakePlaces.Elements(Hut),
            "none" => FakePlaces.Elements(),
            "list" => FakePlaces.Text("[1]"),
            "large" => FakePlaces.Text(new string(' ', 32 * 1024 * 1024) + """{"elements":[]}"""),
            _ => throw new HttpRequestException("Synthetic"),
        }));

        Assert.Equal(["Synthetic hut", "Synthetic peak", "Third"], await NamesAsync());
    }

    [Fact]
    public async Task It_is_renewed_after_a_month_and_a_failure_is_not_repeated_at_once()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var answer = () => FakePlaces.Elements(Hut);
        await WithCopyAsync(async copy =>
        {
            Assert.True(await copy.RenewAsync(Token));
            _clock.Advance(TimeSpan.FromDays(29));
            Assert.False(await copy.RenewAsync(Token));
            Assert.Single(orchard.Places.Requests);

            _clock.Advance(TimeSpan.FromDays(2));
            orchard.Places.Answer = () => FakePlaces.Text("Busy", HttpStatusCode.GatewayTimeout);
            Assert.False(await copy.RenewAsync(Token));
            Assert.Equal(2, orchard.Places.Requests.Count);
            orchard.Places.Answer = answer;
            _clock.Advance(TimeSpan.FromHours(5));
            Assert.False(await copy.RenewAsync(Token));
            Assert.Equal(2, orchard.Places.Requests.Count);
            _clock.Advance(TimeSpan.FromHours(2));
            Assert.True(await copy.RenewAsync(Token));
            Assert.Equal(3, orchard.Places.Requests.Count);
        }, answer);
    }

    [Fact]
    public async Task Without_an_address_nothing_is_asked()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        using var client = new OverpassClient(Microsoft.Extensions.Options.Options.Create(new PlacesOptions { Handler = orchard.Places }));
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");

        await scope.UsingAsync(async s =>
            Assert.False(await ActivatorUtilities.CreateInstance<PlaceCopy>(s.ServiceProvider, _clock, client).RenewAsync(Token)));

        Assert.Empty(orchard.Places.Requests);
    }

    [Fact]
    public async Task The_task_looks_every_hour()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        IBackgroundTask[] tasks = [];
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        await scope.UsingAsync(s =>
        {
            tasks = [.. s.ServiceProvider.GetServices<IBackgroundTask>()];
            return Task.CompletedTask;
        });

        var task = Assert.Single(tasks.OfType<PlaceCopyTask>());
        Assert.Equal("25 * * * *", ((BackgroundTaskAttribute)Attribute.GetCustomAttribute(task.GetType(), typeof(BackgroundTaskAttribute))!).Schedule);
    }

    [Fact]
    public async Task The_answer_is_compressed_and_asked_again_only_when_it_changes()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _) = await orchard.ActiveUserAsync();
        Assert.Equal(HttpStatusCode.NoContent, (await user.GetAsync(Path, Token)).StatusCode);
        await RenewAsync(Hut);

        async Task<HttpResponseMessage> AskAsync(EntityTagHeaderValue? known)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, Path);
            request.Headers.AcceptEncoding.ParseAdd("gzip, br");
            if (known is not null)
            {
                request.Headers.IfNoneMatch.Add(known);
            }
            return await user.SendAsync(request, Token);
        }

        var first = await AskAsync(null);
        Assert.Equal((HttpStatusCode.OK, "gzip"), (first.StatusCode, Assert.Single(first.Content.Headers.ContentEncoding)));
        Assert.Equal("private, no-cache", string.Join(", ", first.Headers.CacheControl!.ToString().Split(", ").Order(StringComparer.Ordinal).Reverse()));
        Assert.Contains("Accept-Encoding", first.Headers.Vary);
        await using var unpacked = new GZipStream(await first.Content.ReadAsStreamAsync(Token), CompressionMode.Decompress);
        using var reader = new StreamReader(unpacked);
        Assert.Contains("Synthetic hut", await reader.ReadToEndAsync(Token), StringComparison.Ordinal);

        Assert.Equal(HttpStatusCode.NotModified, (await AskAsync(first.Headers.ETag)).StatusCode);
        _clock.Advance(TimeSpan.FromDays(31));
        await RenewAsync(Hut, Peak);
        Assert.Equal(HttpStatusCode.OK, (await AskAsync(first.Headers.ETag)).StatusCode);
        // Who does not unpack gets it plain
        Assert.Equal(["Synthetic hut", "Synthetic peak"], await NamesAsync());
    }

    [Fact]
    public async Task Only_active_users_reach_them()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);

        Assert.Equal(HttpStatusCode.Unauthorized, (await orchard.ClientFor(OrchardFixture.SiteHost).GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await orchard.SignedInAsync(GoogleUser.New())).GetAsync(Path, Token)).StatusCode);
    }

    private static async Task ExecuteAsync(string sql)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync(Token);
    }
}
