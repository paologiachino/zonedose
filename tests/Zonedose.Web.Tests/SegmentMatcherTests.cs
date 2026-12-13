using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>When a track counts as a pass on a segment, and the figures of the pass. Synthetic tracks only.</summary>
public sealed class SegmentMatcherTests
{
    private const double Latitude = 45.07;
    private const double Longitude = 7.68;
    private static readonly double MetresPerDegree = 6_371_000 * Math.PI / 180;
    private static readonly DateTimeOffset Start = new(2026, 10, 5, 7, 0, 0, TimeSpan.Zero);
    private static readonly SegmentRules Cycling = SegmentSports.Rules(SegmentSports.Cycling);

    /// <summary>
    /// A track through these corners (metres east and north of a fixed point, seconds from the
    /// start), with a point at each corner and every <paramref name="spacing"/> metres between.
    /// </summary>
    private static StoredTrack Track(double spacing, params (double East, double North, double Seconds)[] corners)
    {
        var points = new List<(double East, double North, double Seconds, double Distance)> { (corners[0].East, corners[0].North, corners[0].Seconds, 0) };
        for (var c = 1; c < corners.Length; c++)
        {
            var (a, b) = (corners[c - 1], corners[c]);
            var length = Math.Sqrt(Math.Pow(b.East - a.East, 2) + Math.Pow(b.North - a.North, 2));
            var before = points[^1].Distance;
            for (var d = spacing; d < length - 0.001; d += spacing)
            {
                var f = d / length;
                points.Add((a.East + f * (b.East - a.East), a.North + f * (b.North - a.North), a.Seconds + f * (b.Seconds - a.Seconds), before + d));
            }
            points.Add((b.East, b.North, b.Seconds, before + length));
        }
        return new StoredTrack(
            42, Start,
            [.. points.Select(p => Longitude + p.East / (MetresPerDegree * Math.Cos(Latitude * Math.PI / 180)))],
            [.. points.Select(p => Latitude + p.North / MetresPerDegree)],
            [.. points.Select(p => p.Seconds)],
            [.. points.Select(p => (double?)(240 + p.North / 20))],
            [.. points.Select(_ => (int?)150)],
            [.. points.Select(p => (double?)p.Distance)],
            [.. points.Select(_ => (double?)5)],
            [.. points.Select(_ => (int?)200)],
            [.. points.Select(_ => (double?)85)]);
    }

    private static StoredTrack Track(params (double East, double North, double Seconds)[] corners) => Track(10, corners);

    /// <summary>The same corners at a steady 5 m/s.</summary>
    private static StoredTrack Ride(params (double East, double North)[] corners)
    {
        var seconds = 0.0;
        return Track([.. corners.Select((c, i) =>
        {
            if (i > 0)
            {
                seconds += Math.Sqrt(Math.Pow(c.East - corners[i - 1].East, 2) + Math.Pow(c.North - corners[i - 1].North, 2)) / 5;
            }
            return (c.East, c.North, seconds);
        })]);
    }

    private static SegmentLine Whole(StoredTrack track) => SegmentGeometry.Cut(track, 0, track.Seconds.Length - 1);

    /// <summary>1000 m due north.</summary>
    private static readonly SegmentLine North = Whole(Ride((0, 0), (0, 1000)));

    private static IReadOnlyList<SegmentPass> Passes(StoredTrack track, SegmentLine? line = null, SegmentRules? rules = null) =>
        SegmentMatcher.Passes(track, line ?? North, rules ?? Cycling);

    [Fact]
    public void A_ride_passes_on_the_segment_cut_from_it()
    {
        var ride = Ride((0, -300), (0, 1300));
        var line = SegmentGeometry.Cut(ride, 30, 130);

        var own = Assert.Single(Passes(ride, line));

        Assert.Equal(1, own.Number);
        Assert.Equal(60, (own.StartTime - Start).TotalSeconds, 0.1);
        Assert.Equal(200, own.Seconds, 1.0);
        Assert.Equal(200, own.MovingSeconds, 1.0);
        Assert.Equal(1000, own.DistanceMeters, 5.0);
        Assert.Equal(5.0, own.AverageSpeedMps, 0.05);
        Assert.Equal(200, own.AveragePowerWatts!.Value, 0.1);
    }

    [Fact]
    public void The_whole_ride_can_be_the_segment()
    {
        var ride = Ride((0, 0), (0, 1000));
        Assert.Equal(200, Assert.Single(Passes(ride, Whole(ride))).Seconds, 0.1);
    }

    [Fact]
    public void The_other_direction_is_not_a_pass() =>
        Assert.Empty(Passes(Ride((0, 1300), (0, -300))));

    [Fact]
    public void A_parallel_road_is_a_pass_only_within_the_distance_of_the_sport()
    {
        Assert.Empty(Passes(Ride((40, -300), (40, 1300))));
        Assert.Empty(Passes(Ride((30, -300), (30, 1300))));
        Assert.Single(Passes(Ride((30, -300), (30, 1300)), rules: SegmentSports.Rules(SegmentSports.Hiking)));
    }

    [Fact]
    public void Gps_drift_of_10_m_is_still_a_pass() =>
        Assert.Single(Passes(Ride((0, -300), (10, 100), (-10, 400), (10, 700), (-5, 1300))));

    [Fact]
    public void A_detour_is_not_a_pass() =>
        Assert.Empty(Passes(Ride((0, -300), (0, 400), (100, 400), (100, 600), (0, 600), (0, 1300))));

    /// <summary>35 m to the side and back adds about 1%: only the distance from the line can refuse it.</summary>
    [Fact]
    public void A_detour_of_almost_the_same_length_is_not_a_pass() =>
        Assert.Empty(Passes(Ride((0, -300), (0, 300), (35, 400), (0, 500), (0, 1300))));

    [Fact]
    public void Turning_back_halfway_and_starting_again_is_not_a_pass() =>
        Assert.Empty(Passes(Ride((0, -300), (0, 500), (0, 300), (0, 1300))));

    [Fact]
    public void A_track_that_starts_or_ends_mid_segment_is_not_a_pass()
    {
        Assert.Empty(Passes(Ride((0, 200), (0, 1300))));
        Assert.Empty(Passes(Ride((0, -300), (0, 800))));
    }

    [Fact]
    public void Going_back_to_the_start_counts_from_the_last_departure()
    {
        // Past the start by 100 m, back behind it, then the whole segment
        var pass = Assert.Single(Passes(Ride((0, -300), (0, 100), (0, -100), (0, 1300))));
        Assert.Equal(200, pass.Seconds, 1.0);
        Assert.Equal((400 + 200 + 100) / 5, (pass.StartTime - Start).TotalSeconds, 1.0);
    }

    [Fact]
    public void Two_laps_are_two_passes()
    {
        (double, double)[] lap = [(0, 500), (500, 500), (500, 0), (0, 0)];
        var passes = Passes(Ride([(0, 0), .. lap, .. lap]), Whole(Ride((0, 50), (0, 450))));

        Assert.Equal([1, 2], passes.Select(p => p.Number));
        Assert.All(passes, p => Assert.Equal(80, p.Seconds, 1.0));
        Assert.True(passes[1].StartTime >= passes[0].StartTime.AddSeconds(passes[0].Seconds));
    }

    [Fact]
    public void A_closed_loop_ridden_three_times_is_three_passes()
    {
        (double, double)[] lap = [(0, 500), (500, 500), (500, 0), (0, 0)];
        var passes = Passes(Ride([(0, 0), .. lap, .. lap, .. lap]), Whole(Ride([(0, 0), .. lap])));

        Assert.Equal(3, passes.Count);
        Assert.All(passes, p => Assert.Equal(400, p.Seconds, 1.0));
    }

    [Fact]
    public void Points_far_apart_still_give_the_time()
    {
        // Points at -400, -250, -100, 50, ...: none on the ends of the segment
        var pass = Assert.Single(Passes(Track(150, (0, -400, 0), (0, 1700, 420))));
        Assert.Equal(200, pass.Seconds, 2.0);
        Assert.Equal(200, pass.MovingSeconds, 2.0);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_stop_counts_in_the_time_but_not_in_the_moving_time(bool recordedWhileStopped)
    {
        (double, double, double)[] stop = recordedWhileStopped
            ? [.. Enumerable.Range(0, 121).Select(s => (0.0, 500.0, 160.0 + s))]
            : [(0, 500, 160), (0, 500, 280)];

        var pass = Assert.Single(Passes(Track([(0, -300, 0), .. stop, (0, 1300, 440)])));

        Assert.Equal(320, pass.Seconds, 1.0);
        Assert.Equal(200, pass.MovingSeconds, 12.0);
        Assert.Equal(1000.0 / 320, pass.AverageSpeedMps, 0.05);
    }

    [Fact]
    public void Without_watch_distance_the_geometry_is_used()
    {
        var ride = Ride((0, -300), (0, 1300));
        var pass = Assert.Single(Passes(ride with { DistancesMeters = new double?[ride.Seconds.Length] }));
        Assert.Equal(1000, pass.DistanceMeters, 5.0);
    }

    [Fact]
    public void Without_a_power_meter_power_is_null()
    {
        var ride = Ride((0, -300), (0, 1300));
        Assert.Null(Assert.Single(Passes(ride with { PowersWatts = new int?[ride.Seconds.Length] })).AveragePowerWatts);
    }

    [Fact]
    public void Cutting_a_track_starts_the_distances_at_zero()
    {
        var line = SegmentGeometry.Cut(Ride((0, -300), (0, 1300)), 30, 130);

        Assert.Equal(101, line.Longitudes.Length);
        Assert.Equal(101, line.Latitudes.Length);
        Assert.Equal(101, line.AltitudesMeters.Length);
        Assert.Equal(0, line.DistancesMeters[0]);
        Assert.Equal(1000, line.LengthMeters, 0.001);
        Assert.Equal(Latitude, line.Latitudes[0], 0.0000001);
        Assert.Equal(240, line.AltitudesMeters[0]!.Value, 0.001);
        Assert.Equal(5.0, SegmentGeometry.AverageGrade(line)!.Value, 0.001);
        Assert.Null(SegmentGeometry.AverageGrade(line with { AltitudesMeters = new double?[101] }));
    }

    [Fact]
    public void Climbing_ignores_the_noise_of_the_watch()
    {
        Assert.Equal((0.0, 0.0), SegmentGeometry.Climb([240, 241, 240, 241, 240]));
        Assert.Null(SegmentGeometry.Climb([null, 240]));

        var (gain, loss) = SegmentGeometry.Climb([.. Enumerable.Range(0, 21).Select(i => (double?)(240 + i))])!.Value;
        Assert.InRange(gain, 18, 20);
        Assert.Equal(0, loss);
    }
}
