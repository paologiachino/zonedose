using System.Net;
using System.Net.Http.Json;
using Npgsql;

namespace Zonedose.Web.Tests;

/// <summary>GPS tracks: downloaded with the sync, stored in PostGIS, shown only to their owner.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminTrackTests(OrchardFixture orchard)
{
    private sealed record SyncOut(int Fetched, int Added, int Tracks_added);

    private sealed record ActivityOut(long Id, bool Has_track);

    private sealed record TrackOut(long Activity_id, DateTimeOffset Started_at, double[][] Coordinates, double[] Seconds,
        double?[] Altitude_m, int?[] Heart_rate, double?[] Distance_m, double?[] Speed_mps, int?[] Power_w, double?[] Cadence_rpm);

    private sealed record MeasuresOut(long Activity_id, double[] Seconds, int?[] Heart_rate, double?[] Distance_m,
        double?[] Speed_mps, int?[] Power_w, double?[] Cadence_rpm);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 9, 1, 6, 0, 0, DateTimeKind.Utc);

    private async Task<(HttpClient Client, string Id, string Key)> ConnectedUserAsync()
    {
        var (client, id) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        return (client, id, key);
    }

    private static async Task<SyncOut> SyncAsync(HttpClient client)
    {
        var response = await client.PostAsync("/api/garmin/sync");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SyncOut>(Token))!;
    }

    [Fact]
    public async Task The_sync_stores_the_track_and_the_owner_reads_it_back()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var run = FakeActivity.New(Day).WithTrack(20);
        orchard.Garmin.AddActivities(key, run);

        Assert.Equal(1, (await SyncAsync(user)).Tracks_added);

        Assert.True(Assert.Single((await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!).Has_track);
        var track = (await user.GetFromJsonAsync<TrackOut>($"/api/garmin/activities/{run.Id}/track", Token))!;
        Assert.Equal(new DateTimeOffset(Day), track.Started_at);
        Assert.Equal(20, track.Coordinates.Length);
        Assert.Equal(7.68, track.Coordinates[0][0], 6);   // GeoJSON order: longitude first
        Assert.Equal(45.07, track.Coordinates[0][1], 6);
        Assert.Equal([0.0, 5.0, 10.0], track.Seconds.Take(3));
        Assert.Equal(240, track.Altitude_m[0]!.Value, 1);
        Assert.Equal(140, track.Heart_rate[0]);
        Assert.Equal(13.6, track.Distance_m[1]!.Value, 2);
        Assert.Equal(2.72, track.Speed_mps[0]!.Value, 3);
        Assert.Equal([250, 251, 252], track.Power_w.Take(3));
        Assert.Equal(85.5, track.Cadence_rpm[0]);

        // In PostGIS as a real line: about 20 points x 13.6 m north-east
        await using var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection);
        await conn.OpenAsync(Token);
        await using var cmd = new NpgsqlCommand(
            $"SELECT ST_GeometryType(track), ST_SRID(track), ST_Length(track::geography) FROM \"{orchard.ZonedoseTablePrefix}_zonedose_garmin_tracks\" WHERE user_id = $1", conn);
        cmd.Parameters.AddWithValue(id);
        await using var reader = await cmd.ExecuteReaderAsync(Token);
        Assert.True(await reader.ReadAsync(Token));
        Assert.Equal("ST_LineString", reader.GetString(0));
        Assert.Equal(4326, reader.GetInt32(1));
        Assert.InRange(reader.GetDouble(2), 240, 280);
    }

    [Fact]
    public async Task Only_the_owner_sees_a_track()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, key) = await ConnectedUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var run = FakeActivity.New(Day).WithTrack(5);
        orchard.Garmin.AddActivities(key, run);
        await SyncAsync(alice);

        Assert.Equal(HttpStatusCode.OK, (await alice.GetAsync($"/api/garmin/activities/{run.Id}/track", Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/api/garmin/activities/{run.Id}/track", Token)).StatusCode);
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync($"/api/garmin/activities/{run.Id}/track", Token)).StatusCode);
    }

    [Fact]
    public async Task Indoor_missing_empty_and_corrupt_files_are_settled_once()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var indoor = FakeActivity.New(Day) with { Indoor = true };
        var missing = FakeActivity.New(Day.AddHours(1)) with { File = "missing" };
        var empty = FakeActivity.New(Day.AddHours(2));
        var corrupt = FakeActivity.New(Day.AddHours(3)) with { File = "corrupt" };
        orchard.Garmin.AddActivities(key, indoor, missing, empty, corrupt);

        var first = await SyncAsync(user);
        var second = await SyncAsync(user);

        Assert.Equal(0, first.Tracks_added);
        // Each asked once, never again on the second sync
        foreach (var a in new[] { indoor, missing, empty, corrupt })
        {
            Assert.Equal(1, orchard.Garmin.Downloads.Count(d => d == a.Id));
            // Known to have nothing, unlike one still to be read
            Assert.Empty((await MeasuresAsync(user, a.Id))!.Seconds);
        }
        Assert.Equal(0, second.Tracks_added);
        Assert.All((await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!, a => Assert.False(a.Has_track));
    }

    [Fact]
    public async Task A_sync_asked_by_the_user_downloads_a_few_tracks_newest_first()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var runs = Enumerable.Range(0, 15).Select(i => FakeActivity.New(Day.AddDays(-i)).WithTrack(3)).ToArray();
        orchard.Garmin.AddActivities(key, runs);

        Assert.Equal(10, (await SyncAsync(user)).Tracks_added);
        var list = (await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!;
        Assert.All(list.Take(10), a => Assert.True(a.Has_track));
        Assert.All(list.Skip(10), a => Assert.False(a.Has_track));

        // The next sync continues with the older ones
        Assert.Equal(5, (await SyncAsync(user)).Tracks_added);
    }

    [Fact]
    public async Task Garmin_failing_on_downloads_keeps_the_activities_and_the_next_sync_catches_up()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        orchard.Garmin.AddActivities(key, FakeActivity.New(Day).WithTrack(3));

        orchard.Garmin.DownloadsDown = true;
        SyncOut sync;
        try
        {
            sync = await SyncAsync(user);
        }
        finally
        {
            orchard.Garmin.DownloadsDown = false;
        }

        Assert.Equal((1, 0), (sync.Added, sync.Tracks_added));
        Assert.Equal(1, (await SyncAsync(user)).Tracks_added);
    }

    [Fact]
    public async Task A_track_without_a_power_meter_or_stored_before_the_new_figures_has_nulls_for_them()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, id, key) = await ConnectedUserAsync();
        var noPower = (FakeActivity.New(Day.AddDays(1)) with { Power = false }).WithTrack(5);
        var older = FakeActivity.New(Day.AddDays(2)).WithTrack(5);
        orchard.Garmin.AddActivities(key, noPower, older);
        await SyncAsync(user);

        var track = (await user.GetFromJsonAsync<TrackOut>($"/api/garmin/activities/{noPower.Id}/track", Token))!;
        Assert.All(track.Power_w, Assert.Null);
        Assert.Equal(85.5, track.Cadence_rpm[0]);

        // As a track stored before the columns existed: the arrays come back aligned, all null
        await using (var conn = new NpgsqlConnection(OrchardFixture.MigratorConnection))
        {
            await conn.OpenAsync(Token);
            await using var cmd = new NpgsqlCommand($"""
                UPDATE "{orchard.ZonedoseTablePrefix}_zonedose_garmin_tracks"
                SET distances_m = NULL, speeds_mps = NULL, powers_w = NULL, cadences_rpm = NULL
                WHERE user_id = $1 AND activity_id = $2
                """, conn);
            cmd.Parameters.AddWithValue(id);
            cmd.Parameters.AddWithValue(older.Id);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync(Token));
        }
        track = (await user.GetFromJsonAsync<TrackOut>($"/api/garmin/activities/{older.Id}/track", Token))!;
        Assert.Equal(5, track.Coordinates.Length);
        Assert.Equal(5, track.Power_w.Length);
        Assert.All(track.Power_w, Assert.Null);
        Assert.All(track.Distance_m, Assert.Null);
        Assert.Equal(140, track.Heart_rate[0]);
    }

    private static async Task<MeasuresOut?> MeasuresAsync(HttpClient client, long id)
    {
        var response = await client.GetAsync($"/api/garmin/activities/{id}/measures", Token);
        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            return null;
        }
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<MeasuresOut>(Token);
    }

    [Fact]
    public async Task An_indoor_activity_has_its_measures_and_no_track()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var padel = (FakeActivity.New(Day) with { Type = "padel", Power = false }).WithMeasures(20);
        orchard.Garmin.AddActivities(key, padel);

        Assert.Equal(0, (await SyncAsync(user)).Tracks_added);

        Assert.False(Assert.Single((await user.GetFromJsonAsync<ActivityOut[]>("/api/garmin/activities", Token))!).Has_track);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync($"/api/garmin/activities/{padel.Id}/track", Token)).StatusCode);
        var measures = (await MeasuresAsync(user, padel.Id))!;
        Assert.Equal(padel.Id, measures.Activity_id);
        Assert.Equal(20, measures.Seconds.Length);
        Assert.Equal([0.0, 5.0, 10.0], measures.Seconds.Take(3));
        Assert.Equal([140, 141, 142], measures.Heart_rate.Take(3));
        Assert.Equal(13.6, measures.Distance_m[1]!.Value, 2);
        Assert.Equal(2.72, measures.Speed_mps[0]!.Value, 3);
        Assert.Equal(85.5, measures.Cadence_rpm[0]);
        Assert.Equal(20, measures.Power_w.Length);
        Assert.All(measures.Power_w, Assert.Null);

        // Not downloaded again
        await SyncAsync(user);
        Assert.Equal(1, orchard.Garmin.Downloads.Count(d => d == padel.Id));
    }

    [Fact]
    public async Task Only_the_owner_sees_the_measures()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (alice, _, key) = await ConnectedUserAsync();
        var (bob, _) = await orchard.ActiveUserAsync();
        var padel = FakeActivity.New(Day).WithMeasures(5);
        orchard.Garmin.AddActivities(key, padel);
        await SyncAsync(alice);

        Assert.NotNull(await MeasuresAsync(alice, padel.Id));
        Assert.Null(await MeasuresAsync(bob, padel.Id));
        var pending = await orchard.SignedInAsync(GoogleUser.New());
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync($"/api/garmin/activities/{padel.Id}/measures", Token)).StatusCode);
    }

    [Fact]
    public async Task There_are_no_measures_before_the_download_nor_beside_a_track()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var padel = FakeActivity.New(Day).WithMeasures(5);
        var run = FakeActivity.New(Day.AddDays(1)).WithTrack(5);
        orchard.Garmin.AddActivities(key, padel, run);
        orchard.Garmin.DownloadsDown = true;
        try
        {
            await SyncAsync(user);
        }
        finally
        {
            orchard.Garmin.DownloadsDown = false;
        }
        Assert.Null(await MeasuresAsync(user, padel.Id));

        await SyncAsync(user);
        Assert.NotNull(await MeasuresAsync(user, padel.Id));
        Assert.Null(await MeasuresAsync(user, run.Id));
    }

    [Theory]
    [InlineData("fit", true)]
    [InlineData("missing", false)]
    public async Task Measures_go_when_the_edited_activity_has_a_track_or_no_file(string file, bool hasTrack)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (user, _, key) = await ConnectedUserAsync();
        var activity = FakeActivity.New(Day).WithMeasures(5);
        orchard.Garmin.AddActivities(key, activity);
        await SyncAsync(user);
        Assert.Equal(5, (await MeasuresAsync(user, activity.Id))!.Seconds.Length);

        orchard.Garmin.Replace(key, activity.WithTrack(6) with { Distance = 5_000, Indoor = false, File = file });
        await SyncAsync(user);

        var measures = await MeasuresAsync(user, activity.Id);
        if (hasTrack)
        {
            Assert.Null(measures);
        }
        else
        {
            Assert.Empty(measures!.Seconds);
        }
    }
}
