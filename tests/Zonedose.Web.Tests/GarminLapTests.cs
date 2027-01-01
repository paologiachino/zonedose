using System.Net;
using System.Net.Http.Json;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>The laps of an activity: read from its file, fetched for those already here, shown only to their owner.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminLapTests(OrchardFixture orchard)
{
    private sealed record LapOut(int Number, double Start_s, double Elapsed_s, double? Timer_s, double? Distance_m, int? Average_hr, int? Max_hr,
        int? Average_power_w, int? Max_power_w, double? Average_cadence_rpm, int? Elevation_gain_m, int? Elevation_loss_m, string? Intensity);

    private sealed record LapsOut(long Activity_id, bool Pending, int Warmup_laps, LapOut[] Laps);

    private sealed record ActivityOut(long Id, bool Has_track);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 9, 1, 6, 0, 0, DateTimeKind.Utc);

    private static readonly DateTimeOffset Start = new(Day);

    private static FakeLap[] TwoLaps(DateTimeOffset start) =>
        [new(start, 40, 38, 108.8, 112, 128, 120, 180, 82.5, 4, 1, Intensity: 2), new(start.AddSeconds(40), 55, Intensity: 0)];

    private async Task<(HttpClient Client, string Id, string Key)> ConnectedUserAsync()
    {
        var (client, id) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, id, key);
    }

    private static async Task SyncAsync(HttpClient client) =>
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);

    private static async Task<LapsOut> LapsAsync(HttpClient client, long id) =>
        (await client.GetFromJsonAsync<LapsOut>($"/api/garmin/activities/{id}/laps", Token))!;

    /// <summary>As the activities stored before the laps were: file read, laps not.</summary>
    private async Task ForgetLapsAsync(string userId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand($"""
            DELETE FROM "{orchard.ZonedoseTablePrefix}_zonedose_garmin_laps" WHERE user_id = '{userId}';
            UPDATE "{orchard.ZonedoseTablePrefix}_zonedose_garmin_activities" SET laps_read = false WHERE user_id = '{userId}';
            """, conn);
        await cmd.ExecuteNonQueryAsync(Token);
    }

    private int DownloadsOf(FakeActivity activity) => orchard.Garmin.Downloads.Count(d => d == activity.Id);

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task The_sync_stores_the_laps_with_a_track_or_without(bool indoor)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var ride = (indoor ? FakeActivity.New(Day).WithMeasures(20) : FakeActivity.New(Day).WithTrack(20)) with { Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, ride);

        await SyncAsync(user);

        var laps = await LapsAsync(user, ride.Id);
        Assert.Equal((ride.Id, false), (laps.Activity_id, laps.Pending));
        Assert.Equal(
            [
                new LapOut(1, 0, 40, 38, 108.8, 112, 128, 120, 180, 82.5, 4, 1, "warmup"),
                new LapOut(2, 40, 55, null, null, null, null, null, null, null, null, null, "active"),
            ],
            laps.Laps);
    }

    [Fact]
    public async Task A_lap_starts_from_the_same_moment_as_the_track()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var late = FakeActivity.New(Day).WithTrack(20);
        // The first two records had no position yet: the track starts 10 seconds after the watch
        late = late with { Track = [.. late.Track.Select((p, i) => i < 2 ? p with { Latitude = double.NaN, Longitude = double.NaN } : p)], Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, late);

        await SyncAsync(user);

        Assert.Equal([-10.0, 30.0], (await LapsAsync(user, late.Id)).Laps.Select(l => l.Start_s));
    }

    [Fact]
    public async Task The_laps_of_activities_already_here_are_fetched_without_touching_the_track()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with { Laps = TwoLaps(Start) };
        var indoor = FakeActivity.New(Day.AddDays(1)).WithMeasures(20) with { Laps = TwoLaps(Start.AddDays(1)) };
        var single = FakeActivity.New(Day.AddDays(2)).WithTrack(5);
        orchard.Garmin.AddActivities(key, ride, indoor, single);
        await SyncAsync(user);
        await ForgetLapsAsync(id);
        var storedAt = await TrackStoredAtAsync(id, ride.Id);

        var before = await LapsAsync(user, ride.Id);
        Assert.True(before.Pending);
        Assert.Empty(before.Laps);
        // Garmin counts one lap: nothing to wait for
        Assert.False((await LapsAsync(user, single.Id)).Pending);
        Assert.Equal(2, (await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!.Count(a => a.Has_track));

        await SyncAsync(user);

        Assert.Equal(2, (await LapsAsync(user, ride.Id)).Laps.Length);
        Assert.Equal(2, (await LapsAsync(user, indoor.Id)).Laps.Length);
        Assert.Equal(storedAt, await TrackStoredAtAsync(id, ride.Id));
        Assert.Equal((2, 2, 1), (DownloadsOf(ride), DownloadsOf(indoor), DownloadsOf(single)));

        await SyncAsync(user);
        Assert.Equal((2, 2, 1), (DownloadsOf(ride), DownloadsOf(indoor), DownloadsOf(single)));
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("corrupt")]
    public async Task A_file_gone_or_unreadable_is_asked_once_and_the_track_stays(string file)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with { Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);
        await ForgetLapsAsync(id);
        orchard.Garmin.Replace(key, ride with { File = file });

        await SyncAsync(user);
        await SyncAsync(user);

        Assert.Equal(2, DownloadsOf(ride));
        var laps = await LapsAsync(user, ride.Id);
        Assert.False(laps.Pending);
        Assert.Empty(laps.Laps);
        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync($"/api/garmin/activities/{ride.Id}/track", Token)).StatusCode);
    }

    [Fact]
    public async Task Files_never_read_come_before_the_laps()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(3) with { Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);
        await ForgetLapsAsync(id);
        // As many as a sync downloads, all older
        orchard.Garmin.AddActivities(key, [.. Enumerable.Range(1, 10).Select(i => FakeActivity.New(Day.AddDays(-i)).WithTrack(3))]);

        await SyncAsync(user);
        Assert.True((await LapsAsync(user, ride.Id)).Pending);

        await SyncAsync(user);
        Assert.False((await LapsAsync(user, ride.Id)).Pending);
    }

    [Fact]
    public async Task An_activity_changed_on_garmin_has_its_new_laps()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with { Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);

        orchard.Garmin.Replace(key, ride with { Distance = 9_000, Laps = [new FakeLap(Start, 95)] });
        await SyncAsync(user);

        Assert.Equal(95, Assert.Single((await LapsAsync(user, ride.Id)).Laps).Elapsed_s);
    }

    [Fact]
    public async Task Only_the_owner_sees_the_laps()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, key) = await ConnectedUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with { Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(alice);

        var path = $"/api/garmin/activities/{ride.Id}/laps";
        Assert.Equal(HttpStatusCode.OK, (await alice.GetAsync(path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync(path, Token)).StatusCode);
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync(path, Token)).StatusCode);
    }

    private static Task<HttpResponseMessage> WarmupAsync(HttpClient client, long id, object? body) =>
        client.SendApiAsync(HttpMethod.Put, $"/api/garmin/activities/{id}/laps/warmup", body);

    [Theory]
    // As the file has them: 2 is a warm-up, 0 is not, null says nothing
    [InlineData(new[] { 2, 0, 0 }, 1)]
    [InlineData(new[] { 2, 2, 0 }, 2)]
    [InlineData(new[] { 0, 2, 0 }, 0)]
    [InlineData(new[] { 2, 2, 2 }, 0)]
    public async Task The_laps_the_file_calls_warmup_count_only_from_the_start(int[] intensities, int warmup)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with
        {
            Laps = [.. intensities.Select((x, i) => new FakeLap(Start.AddSeconds(i * 30), 30, Intensity: (byte)x))],
        };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);

        Assert.Equal(warmup, (await LapsAsync(user, ride.Id)).Warmup_laps);
    }

    [Fact]
    public async Task The_warmup_chosen_is_remembered_over_the_file_and_after_a_change_on_garmin()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with { Laps = [.. TwoLaps(Start), new FakeLap(Start.AddSeconds(95), 5)] };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(user);

        var none = await WarmupAsync(user, ride.Id, new { laps = 0 });
        Assert.Equal(HttpStatusCode.OK, none.StatusCode);
        Assert.Equal(0, (await none.Content.ReadFromJsonAsync<LapsOut>(Token))!.Warmup_laps);
        Assert.Equal(0, (await LapsAsync(user, ride.Id)).Warmup_laps);

        await WarmupAsync(user, ride.Id, new { laps = 2 });
        Assert.Equal(2, (await LapsAsync(user, ride.Id)).Warmup_laps);

        // Fewer laps than were chosen: one always remains
        orchard.Garmin.Replace(key, ride with { Distance = 9_000, Laps = TwoLaps(Start) });
        await SyncAsync(user);
        var after = await LapsAsync(user, ride.Id);
        Assert.Equal((2, 1), (after.Laps.Length, after.Warmup_laps));
    }

    [Fact]
    public async Task The_warmup_leaves_a_lap_and_is_only_for_the_owner()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, key) = await ConnectedUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var ride = FakeActivity.New(Day).WithTrack(20) with { Laps = TwoLaps(Start) };
        orchard.Garmin.AddActivities(key, ride);
        await SyncAsync(alice);

        foreach (var refused in new object[] { new { laps = 2 }, new { laps = -1 }, new { } })
        {
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await WarmupAsync(alice, ride.Id, refused)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.NotFound, (await WarmupAsync(bob, ride.Id, new { laps = 0 })).StatusCode);
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        Assert.Equal(HttpStatusCode.Forbidden, (await WarmupAsync(pending, ride.Id, new { laps = 0 })).StatusCode);
        Assert.Equal(1, (await LapsAsync(alice, ride.Id)).Warmup_laps);
    }

    /// <summary>The database itself hides the rows of another person from the application's role.</summary>
    [Fact]
    public async Task Row_level_security_hides_the_laps_of_others()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day).WithTrack(20) with { Laps = TwoLaps(Start) });
        await SyncAsync(user);

        await using var conn = new NpgsqlConnection(OrchardFixture.AppConnection);
        await conn.OpenAsync(Token);
        async Task<long> CountAsAsync(string who)
        {
            await using var tx = await conn.BeginTransactionAsync(Token);
            await using var cmd = new NpgsqlCommand(
                $"SELECT set_config('zonedose.user_id', '{who}', true); SELECT count(*) FROM \"{orchard.ZonedoseTablePrefix}_zonedose_garmin_laps\"", conn, tx);
            await using var reader = await cmd.ExecuteReaderAsync(Token);
            await reader.NextResultAsync(Token);
            await reader.ReadAsync(Token);
            return reader.GetInt64(0);
        }

        Assert.Equal(2, await CountAsAsync(id));
        Assert.Equal(0, await CountAsAsync("someone-else"));
    }

    private async Task<DateTime> TrackStoredAtAsync(string userId, long activityId)
    {
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(
            $"SELECT created_at FROM \"{orchard.ZonedoseTablePrefix}_zonedose_garmin_tracks\" WHERE user_id = '{userId}' AND activity_id = {activityId}", conn);
        return (DateTime)(await cmd.ExecuteScalarAsync(Token))!;
    }
}
