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
    public void The_next_bend_of_a_hairpin_road_does_not_hide_the_arrival()
    {
        // Reaches the end 12 m to its side; the road turns and comes back down 1 m from it
        var pass = Assert.Single(Passes(Ride((-12, -300), (-12, 1050), (1, 1050), (1, 500))));
        Assert.Equal(200, pass.Seconds, 1.0);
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

    // ----- Realistic recordings: a point a second, and a GPS error that wanders slowly.
    // The tracks above are too clean to show what a rest or a lap looks like to a watch.

    private static readonly double[] GpsErrors = [2, 4];

    /// <summary>
    /// A recording through these legs: to a place at a speed (m/s), or, with speed 0, standing still
    /// for <c>Wait</c> seconds. The GPS error is <paramref name="error"/> metres (standard deviation in
    /// each direction) and changes over about a minute; the watch's distance has none.
    /// </summary>
    private static StoredTrack Recording(int seed, double error, (double East, double North) start, params (double East, double North, double Speed, double Wait)[] legs)
    {
        var random = new Random(seed);
        double Normal() => Math.Sqrt(-2 * Math.Log(1 - random.NextDouble())) * Math.Cos(2 * Math.PI * random.NextDouble());
        var keep = Math.Exp(-1 / 60.0);
        var fresh = error * Math.Sqrt(1 - keep * keep);
        double errorEast = Normal() * error, errorNorth = Normal() * error;
        var (east, north, seconds, distance) = (start.East, start.North, 0.0, 0.0);
        var points = new List<(double East, double North, double Seconds, double Distance)>();
        void Record()
        {
            (errorEast, errorNorth) = (errorEast * keep + Normal() * fresh, errorNorth * keep + Normal() * fresh);
            points.Add((east + errorEast, north + errorNorth, seconds, distance));
        }
        Record();
        foreach (var leg in legs)
        {
            for (var waited = 0; leg.Speed == 0 && waited < leg.Wait; waited++)
            {
                seconds++;
                Record();
            }
            while (leg.Speed > 0 && Math.Sqrt(Math.Pow(leg.East - east, 2) + Math.Pow(leg.North - north, 2)) is > 1e-6 and var left)
            {
                var step = Math.Min(leg.Speed, left);
                east += (leg.East - east) / left * step;
                north += (leg.North - north) / left * step;
                distance += step;
                seconds += step / leg.Speed;
                Record();
            }
        }
        return new StoredTrack(
            42, Start,
            [.. points.Select(p => Longitude + p.East / (MetresPerDegree * Math.Cos(Latitude * Math.PI / 180)))],
            [.. points.Select(p => Latitude + p.North / MetresPerDegree)],
            [.. points.Select(p => p.Seconds)],
            new double?[points.Count],
            new int?[points.Count],
            [.. points.Select(p => (double?)p.Distance)],
            new double?[points.Count],
            new int?[points.Count],
            new double?[points.Count]);
    }

    private static SegmentLine Between(StoredTrack track, double from, double to) => SegmentGeometry.Cut(
        track, Array.FindIndex(track.DistancesMeters, d => d >= from), Array.FindIndex(track.DistancesMeters, d => d >= to));

    /// <summary>
    /// Over 100 recordings for each GPS error, at most 5 in 100 may miss the pass or be more than
    /// <paramref name="within"/> seconds off.
    /// </summary>
    private static void AssertTimes(double expected, double within, SegmentRules rules, double speed, params (double East, double North, double Speed, double Wait)[] legs)
    {
        foreach (var error in GpsErrors)
        {
            var line = Between(Recording(9999, error, (0, -300), (0, 1300, speed, 0)), 300, 1300);
            var wrong = Enumerable.Range(0, 100).Count(seed =>
                Passes(Recording(seed, error, (0, -300), legs), line, rules) is not [var pass] || Math.Abs(pass.Seconds - expected) > within);
            Assert.True(wrong <= 5, $"{wrong} of 100 recordings are wrong with a GPS error of {error} m");
        }
    }

    [Fact]
    public void A_recorded_pass_has_the_right_time() =>
        AssertTimes(200, 5, Cycling, 5, (0, 1300, 5, 0));

    [Theory]
    [InlineData(0)]
    [InlineData(8)]
    [InlineData(15)]
    public void A_rest_at_or_after_the_end_is_not_in_the_time(double past) =>
        AssertTimes(200, 10, Cycling, 5, (0, 1000 + past, 5, 0), (0, 0, 0, 600), (0, 1300, 5, 0));

    [Theory]
    [InlineData(0)]
    [InlineData(8)]
    [InlineData(15)]
    public void A_rest_at_or_before_the_start_is_not_in_the_time(double before) =>
        AssertTimes(200, 10, Cycling, 5, (0, -before, 5, 0), (0, 0, 0, 300), (0, 1300, 5, 0));

    [Fact]
    public void A_hike_to_the_top_and_back_the_same_way_counts_the_climb_only() =>
        AssertTimes(1000, 60, SegmentSports.Rules(SegmentSports.Hiking), 1, (0, 1015, 1, 0), (0, 0, 0, 1800), (0, -300, 1.3, 0));

    [Theory]
    [InlineData(-10)]
    [InlineData(0)]
    [InlineData(5)]
    [InlineData(20)]
    public void Every_lap_of_a_loop_counts_even_when_its_end_is_past_its_start(double past)
    {
        (double, double, double, double)[] lap = [(0, 500, 8, 0), (500, 500, 8, 0), (500, 0, 8, 0), (0, 0, 8, 0)];
        foreach (var error in GpsErrors)
        {
            var laps = Enumerable.Range(0, 50).Sum(seed =>
            {
                // Ten laps from 100 m up the first side; the segment is cut from the second
                var track = Recording(seed, error, (0, -300), [(0, 0, 8, 0), .. Enumerable.Repeat(lap, 10).SelectMany(l => l), (0, 200, 8, 0)]);
                return Passes(track, Between(track, 2400, 4400 + past)).Count;
            });
            Assert.True(laps >= 0.97 * 500, $"{laps} of 500 laps found with a GPS error of {error} m");
        }
    }

    /// <summary>A line as a planner draws it: points at the corners only, no times.</summary>
    private static SegmentLine Planned(params (double East, double North)[] corners) =>
        Whole(Track(double.MaxValue, [.. corners.Select(c => (c.East, c.North, 0.0))]));

    private static IReadOnlyList<CoveredStretch> Covered(
        SegmentLine path, SegmentLine line, double lengthTolerance = SegmentSports.PlannedLengthTolerance) =>
        SegmentMatcher.Covered(path, line, Cycling.PlannedToleranceMeters, lengthTolerance);

    [Fact]
    public void A_planned_line_covers_the_segment_on_it()
    {
        // Two points 3 km apart: planners draw straight roads like this
        var found = Assert.Single(Covered(Planned((0, -1000), (0, 2000)), North));

        Assert.Equal(1000, found.FromMeters, 15.0);
        Assert.Equal(2000, found.ToMeters, 15.0);
        Assert.Equal((0, 1), (found.FromPoint, found.ToPoint));
    }

    [Fact]
    public void The_points_of_a_covered_stretch_enclose_it()
    {
        var found = Assert.Single(Covered(Planned((0, -1000), (0, -500), (0, 500), (0, 1500), (0, 2000)), North));

        Assert.Equal((1, 3), (found.FromPoint, found.ToPoint));
    }

    [Fact]
    public void A_planned_line_in_the_other_direction_does_not_cover_it() =>
        Assert.Empty(Covered(Planned((0, 2000), (0, -1000)), North));

    [Fact]
    public void A_planned_line_on_a_parallel_road_does_not_cover_it() =>
        Assert.Empty(Covered(Planned((40, -1000), (40, 2000)), North));

    [Fact]
    public void A_segment_covered_in_part_is_not_listed() =>
        Assert.Empty(Covered(Planned((0, 300), (0, 2000)), North));

    [Fact]
    public void Two_planned_laps_cover_it_twice()
    {
        var found = Covered(Planned((0, -100), (0, 1100), (300, 1100), (300, -100), (0, -100), (0, 1100)), North);

        Assert.Equal(2, found.Count);
        Assert.True(found[0].ToMeters <= found[1].FromMeters);
    }

    [Fact]
    public void A_line_that_cuts_a_bend_covers_it_but_a_ride_there_is_not_a_pass()
    {
        // For 50 m the road swings 28 m aside; the planner draws it straight
        (double, double)[] road = [(0, 0), (0, 475), (28, 500), (0, 525), (0, 1000)];
        var recorded = Whole(Ride(road));

        Assert.Single(Covered(Planned((0, -500), (0, 1500)), recorded));
        Assert.Empty(Passes(Ride((0, -500), (0, 1500)), recorded));
    }

    [Fact]
    public void A_line_drawn_shorter_than_the_recording_covers_it()
    {
        // The recording swings 8 m to each side of the road, and is 7% longer than it
        var recorded = Whole(Ride([.. Enumerable.Range(0, 25).Select(i => (i == 0 ? 0.0 : i % 2 == 0 ? -8.0 : 8.0, i * 42.0))]));
        var drawn = Planned((0, -500), (0, 1500));

        Assert.Single(Covered(drawn, recorded));
        Assert.Empty(Covered(drawn, recorded, SegmentSports.LengthTolerance));
    }

    [Theory]
    [InlineData(-500, 1500)] // beyond both ends and back
    [InlineData(-500, 1000)] // turning at the segment's end
    [InlineData(-500, 1030)]
    [InlineData(0, 1500)]
    public void A_planned_line_there_and_back_covers_it_once(double from, double turn)
    {
        // Both legs are one edge each: the same places are passed twice, just as near
        var found = Assert.Single(Covered(Planned((0, from), (0, turn), (0, from)), North));

        Assert.Equal(-from, found.FromMeters, 15.0);
        Assert.Equal(1000 - from, found.ToMeters, 15.0);
        Assert.Equal((0, 1), (found.FromPoint, found.ToPoint));
    }

    [Fact]
    public void A_planned_line_that_turns_at_the_start_of_the_segment_covers_it()
    {
        var found = Assert.Single(Covered(Planned((0, 1500), (0, 0), (0, 1500)), North));

        Assert.Equal(1500, found.FromMeters, 15.0);
        Assert.Equal((1, 2), (found.FromPoint, found.ToPoint));
    }

    [Fact]
    public void A_planned_climb_ridden_up_and_down_is_always_found()
    {
        // Winding roads drawn with few points, up past the end and back the same way
        for (var seed = 0; seed < 200; seed++)
        {
            var random = new Random(seed);
            var corners = new List<(double East, double North)> { (0, -400) };
            while (corners[^1].North < 1500)
            {
                corners.Add((random.NextDouble() * 120 - 60, corners[^1].North + 60 + random.NextDouble() * 200));
            }
            var up = Planned([.. corners]);
            var climb = Between(Track(10, [.. corners.Select(c => (c.East, c.North, 0.0))]), 400, up.LengthMeters - 30 - random.NextDouble() * 370);

            Assert.True(Covered(Planned([.. corners, .. corners.SkipLast(1).Reverse()]), climb).Count == 1, $"seed {seed}");
        }
    }

    [Fact]
    public void A_line_as_long_as_the_world_is_compared_too() =>
        Assert.Single(Covered(Planned((0, -8_000_000), (0, 2000)), North));

    [Fact]
    public void A_planned_line_of_one_point_covers_nothing() =>
        Assert.Empty(Covered(Planned((0, 0)), North));
}
