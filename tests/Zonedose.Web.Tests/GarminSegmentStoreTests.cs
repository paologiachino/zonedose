using System.Net;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>The tables of segments and passes: whose rows are seen, and how passes are replaced and ranked.</summary>
[Collection(OrchardCollection.Name)]
public sealed class GarminSegmentStoreTests(OrchardFixture orchard)
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static readonly DateTime Day = new(2026, 10, 5, 7, 0, 0, DateTimeKind.Utc);

    private string Segments => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_segments\"";

    private string PassesTable => $"\"{orchard.ZonedoseTablePrefix}_zonedose_garmin_segment_passes\"";

    private async Task<T> ServiceAsync<T>() where T : notnull
    {
        var scope = await orchard.Factory.Services.GetRequiredService<IShellHost>().GetScopeAsync("zonedose");
        T service = default!;
        await scope.UsingAsync(s =>
        {
            service = s.ServiceProvider.GetRequiredService<T>();
            return Task.CompletedTask;
        });
        return service;
    }

    /// <summary>A user with rides whose tracks are stored.</summary>
    private async Task<(HttpClient Client, string UserId, string Key)> RiderAsync(params FakeActivity[] rides)
    {
        var (client, userId) = await orchard.ActiveUserAsync();
        var key = orchard.Garmin.Accept("test-garmin-" + Guid.NewGuid().ToString("N"));
        Assert.Equal(HttpStatusCode.OK, (await client.SendApiAsync(HttpMethod.Put, "/api/garmin/key", new { api_key = key })).StatusCode);
        orchard.Garmin.AddActivities(key, rides);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        return (client, userId, key);
    }

    private static FakeActivity Ride(int daysAgo = 0) => (FakeActivity.New(Day.AddDays(-daysAgo)) with { Type = "road_biking" }).WithTrack(60);

    private static readonly SegmentLine Line = new(
        [7.68, 7.681, 7.681, 7.682], [45.07, 45.071, 45.071, 45.072], [240, null, 241.5, 250], [0, 150, 150, 302.5]);

    private static NewSegment Segment(string name = "Synthetic climb") =>
        new(SegmentSports.Cycling, "custom", name, "confirmed", Line, 10, 0, 3.3);

    private static SegmentPass Pass(double seconds, int number = 1) =>
        new(number, new DateTimeOffset(Day), seconds, seconds - 5, 302, 302 / seconds, 210);

    private async Task SaveAsync(GarminSegmentStore store, string userId, long activityId, long segmentId, params SegmentPass[] passes)
    {
        var track = (await (await ServiceAsync<GarminTrackStore>()).GetAsync(userId, activityId, Token))!;
        await store.SavePassesAsync(userId, activityId, track.StoredAt,
            [new FoundPasses(new SegmentShape(segmentId, SegmentSports.Cycling, Line), passes)], Token);
    }

    [Fact]
    public async Task Nobody_sees_the_segments_of_others()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (_, owner, _) = await RiderAsync(ride);
        var (_, other) = await orchard.ActiveUserAsync();
        var store = await ServiceAsync<GarminSegmentStore>();
        var id = await store.AddAsync(owner, Segment(), DateTimeOffset.UtcNow, Token);
        await SaveAsync(store, owner, ride.Id, id, Pass(60));

        foreach (var table in new[] { Segments, PassesTable })
        {
            Assert.Equal(0, await VisibleRowsAsync(table, null));
            Assert.Equal(0, await VisibleRowsAsync(table, other));
            Assert.Equal(1, await VisibleRowsAsync(table, owner));
        }
        Assert.Null(await store.GetAsync(other, id, Token));
    }

    [Fact]
    public async Task A_segment_comes_back_as_it_was_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (_, user) = await orchard.ActiveUserAsync();
        var store = await ServiceAsync<GarminSegmentStore>();

        var id = await store.AddAsync(user, Segment(), new DateTimeOffset(Day), Token);
        var (segment, line) = (await store.GetAsync(user, id, Token))!.Value;

        Assert.Equal(new StoredSegment(id, "cycling", "custom", "Synthetic climb", "confirmed", 302.5, 10, 0, 3.3,
            false, new DateTimeOffset(Day), 0, null, null), segment);
        Assert.Equal(Line.Longitudes, line.Longitudes);
        Assert.Equal(Line.Latitudes, line.Latitudes);
        Assert.Equal(Line.AltitudesMeters, line.AltitudesMeters);
        Assert.Equal(Line.DistancesMeters, line.DistancesMeters);
    }

    [Fact]
    public async Task Passes_are_ranked_and_equal_times_share_a_place()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (first, second) = (Ride(), Ride(1));
        var (_, user, _) = await RiderAsync(first, second);
        var store = await ServiceAsync<GarminSegmentStore>();
        var id = await store.AddAsync(user, Segment(), DateTimeOffset.UtcNow, Token);
        await SaveAsync(store, user, first.Id, id, Pass(300.2), Pass(310, 2));
        await SaveAsync(store, user, second.Id, id, Pass(299.8), Pass(290, 2));

        var ranking = await store.RankingAsync(user, id, Token);

        Assert.Equal([1, 2, 2, 4], ranking.Select(p => p.Rank));
        Assert.Equal([0.0, 10, 10, 20], ranking.Select(p => p.BehindSeconds));
        Assert.All(ranking, p => Assert.Equal(4, p.Of));
        Assert.Equal("road_biking", ranking[0].ActivityType);
        Assert.Equal((second.Id, Pass(290, 2)), (ranking[0].ActivityId, ranking[0].Pass));

        // The places are those of the whole segment, not of the activity alone
        Assert.Equal([2, 4], (await store.OfActivityAsync(user, first.Id, Token)).Select(p => p.Rank).Order());
        var stored = Assert.Single(await store.ListAsync(user, null, Token));
        Assert.Equal((4, 290.0), (stored.Passes, stored.BestSeconds));
    }

    [Fact]
    public async Task Saving_again_replaces_the_passes_of_that_activity_only()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (first, second) = (Ride(), Ride(1));
        var (_, user, _) = await RiderAsync(first, second);
        var store = await ServiceAsync<GarminSegmentStore>();
        var id = await store.AddAsync(user, Segment(), DateTimeOffset.UtcNow, Token);
        var untouched = await store.AddAsync(user, Segment("Another"), DateTimeOffset.UtcNow, Token);
        await SaveAsync(store, user, first.Id, id, Pass(300), Pass(310, 2));
        await SaveAsync(store, user, first.Id, untouched, Pass(100));
        await SaveAsync(store, user, second.Id, id, Pass(290));

        await SaveAsync(store, user, first.Id, id, Pass(305));

        Assert.Equal([290.0, 305], (await store.RankingAsync(user, id, Token)).Select(p => p.Pass.Seconds));
        Assert.Single(await store.RankingAsync(user, untouched, Token));
        await SaveAsync(store, user, first.Id, id);
        Assert.Equal([290.0], (await store.RankingAsync(user, id, Token)).Select(p => p.Pass.Seconds));
    }

    [Fact]
    public async Task Passes_of_a_replaced_track_are_not_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var ride = Ride();
        var (_, user, _) = await RiderAsync(ride);
        var store = await ServiceAsync<GarminSegmentStore>();
        var id = await store.AddAsync(user, Segment(), DateTimeOffset.UtcNow, Token);
        var track = (await (await ServiceAsync<GarminTrackStore>()).GetAsync(user, ride.Id, Token))!;

        await store.SavePassesAsync(user, ride.Id, track.StoredAt.AddSeconds(-1),
            [new FoundPasses(new SegmentShape(id, SegmentSports.Cycling, Line), [Pass(300)])], Token);

        Assert.Empty(await store.RankingAsync(user, id, Token));
    }

    [Fact]
    public async Task What_was_found_on_a_line_replaced_meanwhile_is_not_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (first, second) = (Ride(), Ride(1));
        var (_, user, _) = await RiderAsync(first, second);
        var store = await ServiceAsync<GarminSegmentStore>();
        var id = await store.AddAsync(user, Segment(), DateTimeOffset.UtcNow, Token);
        await SaveAsync(store, user, first.Id, id, Pass(300));
        var shorter = new SegmentShape(id, SegmentSports.Cycling,
            new SegmentLine(Line.Longitudes[1..], Line.Latitudes[1..], Line.AltitudesMeters[1..], [0, 0, 152.5]));

        Assert.True(await store.ReplaceLineAsync(user, shorter, 8, 1, 5.5, Token));

        var (segment, line) = (await store.GetAsync(user, id, Token))!.Value;
        Assert.Equal((152.5, 8.0, 1.0, 5.5, false, 0),
            (segment.LengthMeters, segment.GainMeters, segment.LossMeters, segment.AverageGrade, segment.Complete, segment.Passes));
        Assert.Equal(shorter.Line.Longitudes, line.Longitudes);
        // A comparison started with the old line ends only now
        await SaveAsync(store, user, second.Id, id, Pass(290));
        await store.SetCompleteAsync(user, new SegmentShape(id, SegmentSports.Cycling, Line), Token);
        Assert.Empty(await store.RankingAsync(user, id, Token));
        Assert.False((await store.GetAsync(user, id, Token))!.Value.Segment.Complete);

        await store.SetCompleteAsync(user, shorter, Token);
        Assert.True((await store.GetAsync(user, id, Token))!.Value.Segment.Complete);
    }

    [Fact]
    public async Task Deleting_the_activity_or_the_segment_deletes_the_passes()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var (kept, deleted) = (Ride(), Ride(1));
        var (client, user, key) = await RiderAsync(kept, deleted);
        var store = await ServiceAsync<GarminSegmentStore>();
        var id = await store.AddAsync(user, Segment(), DateTimeOffset.UtcNow, Token);
        await SaveAsync(store, user, kept.Id, id, Pass(300));
        await SaveAsync(store, user, deleted.Id, id, Pass(290));

        orchard.Garmin.Remove(key, deleted.Id);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/garmin/sync")).StatusCode);
        Assert.Equal(kept.Id, Assert.Single(await store.RankingAsync(user, id, Token)).ActivityId);

        Assert.True(await store.RemoveAsync(user, id, Token));
        Assert.Equal(0, await VisibleRowsAsync(PassesTable, user));
        Assert.False(await store.RemoveAsync(user, id, Token));
    }

    private static async Task<long> VisibleRowsAsync(string table, string? userId)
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
        await using var count = new NpgsqlCommand($"SELECT count(*) FROM {table}", conn, tx);
        return (long)(await count.ExecuteScalarAsync(Token))!;
    }
}
