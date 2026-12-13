using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>
/// Which stretches of a track are worth proposing as segments. Synthetic tracks:
/// a point every 10 m, with the errors of a watch on position and altitude.
/// </summary>
public sealed class SegmentFinderTests
{
    private const double Latitude = 45.07;
    private const double Longitude = 7.68;
    private static readonly double MetresPerDegree = 6_371_000 * Math.PI / 180;
    private static readonly SegmentRules Cycling = SegmentSports.Rules(SegmentSports.Cycling);

    private static (double East, double North) North(double d) => (0, d);

    /// <summary>
    /// A track of this length along a path (due north if none), with its altitude at each distance and
    /// errors that wander slowly: about 3 m on the position, half a metre on the altitude.
    /// </summary>
    private static StoredTrack Track(
        double length, Func<double, double> altitude, Func<double, (double East, double North)>? path = null, int seed = 1,
        double speed = 5, double? stopAt = null)
    {
        var random = new Random(seed);
        double Noise() => Math.Sqrt(-2 * Math.Log(1 - random.NextDouble())) * Math.Cos(2 * Math.PI * random.NextDouble());
        double errorEast = 0, errorNorth = 0, errorUp = 0, pause = 0;
        var points = new List<(double Lon, double Lat, double Seconds, double Altitude, double Distance)>();
        for (var d = 0.0; d <= length; d += 10)
        {
            (errorEast, errorNorth, errorUp) = (errorEast * 0.97 + Noise() * 0.7, errorNorth * 0.97 + Noise() * 0.7, errorUp * 0.9 + Noise() * 0.2);
            var (east, north) = (path ?? North)(d);
            points.Add((
                Longitude + (east + errorEast) / (MetresPerDegree * Math.Cos(Latitude * Math.PI / 180)),
                Latitude + (north + errorNorth) / MetresPerDegree, d / speed + pause, altitude(d) + errorUp, d));
            if (d == stopAt)
            {
                pause = 90;
                points.Add(points[^1] with { Seconds = d / speed + pause });
            }
        }
        return new StoredTrack(
            seed, new DateTimeOffset(2026, 10, 5, 7, 0, 0, TimeSpan.Zero),
            [.. points.Select(p => p.Lon)], [.. points.Select(p => p.Lat)], [.. points.Select(p => p.Seconds)],
            [.. points.Select(p => (double?)p.Altitude)], new int?[points.Count], [.. points.Select(p => (double?)p.Distance)],
            new double?[points.Count], new int?[points.Count], new double?[points.Count]);
    }

    /// <summary>An altitude made of legs: length in metres and grade in percent, then flat.</summary>
    private static Func<double, double> Legs(params (double Length, double Grade)[] legs) => d =>
    {
        var altitude = 300.0;
        foreach (var (length, grade) in legs)
        {
            altitude += Math.Min(d, length) * grade / 100;
            d -= Math.Min(d, length);
        }
        return altitude;
    };

    private static double Flat(double d) => 300;

    /// <summary>The climbs found, as metres from the start of the track.</summary>
    private static (double From, double To)[] Climbs(StoredTrack track) =>
        [.. ClimbFinder.Find(TrackProfile.Of(track)!, Cycling.Climb).Select(Metres)];

    private static (double From, double To) Metres(Stretch s) => (s.From * TrackProfile.StepMeters, s.To * TrackProfile.StepMeters);

    private static void Near(double expected, double actual, double within = 120) => Assert.InRange(actual, expected - within, expected + within);

    [Fact]
    public void A_climb_between_two_flats_is_found()
    {
        var (from, to) = Assert.Single(Climbs(Track(5000, Legs((1500, 0), (2000, 6)))));
        Near(1500, from);
        Near(3500, to);
    }

    [Fact]
    public void A_short_dip_does_not_split_a_climb()
    {
        var (from, to) = Assert.Single(Climbs(Track(5000, Legs((1000, 0), (1200, 6), (150, -5), (1200, 6)))));
        Near(1000, from);
        Near(3550, to);
    }

    [Theory]
    [InlineData(300, -5)]
    [InlineData(400, 0)]
    public void A_descent_or_a_longer_flat_splits_it(double length, double grade) =>
        Assert.Equal(2, Climbs(Track(5000, Legs((1000, 0), (1200, 6), (length, grade), (1200, 6)))).Length);

    [Fact]
    public void A_steep_drop_splits_it_even_when_short() =>
        Assert.Equal(2, Climbs(Track(4000, Legs((500, 0), (800, 15), (80, -18), (800, 15)))).Length);

    [Fact]
    public void A_gentle_drag_before_the_climb_is_left_out()
    {
        var (from, to) = Assert.Single(Climbs(Track(6000, Legs((3000, 1.8), (1500, 7)))));
        Near(3000, from);
        Near(4500, to);
    }

    [Theory]
    [InlineData(400, 8)]
    [InlineData(3000, 2)]
    [InlineData(700, 3.5)]
    public void Too_short_too_gentle_or_too_little_is_no_climb(double length, double grade) =>
        Assert.Empty(Climbs(Track(5000, Legs((1000, 0), (length, grade)))));

    [Fact]
    public void The_errors_of_the_altimeter_are_no_climb()
    {
        for (var seed = 1; seed <= 50; seed++)
        {
            Assert.Empty(Climbs(Track(20_000, Flat, seed: seed)));
        }
    }

    [Fact]
    public void Without_altitudes_there_is_nothing_to_propose()
    {
        var track = Track(5000, Flat);
        Assert.Null(TrackProfile.Of(track with { AltitudesMeters = new double?[track.Seconds.Length] }));
    }

    [Fact]
    public void A_few_missing_altitudes_do_not_matter()
    {
        var track = Track(5000, Legs((1500, 0), (2000, 6)));
        track.AltitudesMeters[0] = null;
        for (var i = 200; i < 210; i++)
        {
            track.AltitudesMeters[i] = null;
        }
        Assert.Single(Climbs(track));
    }

    // ----- Flats

    /// <summary>The flats found on the first of these tracks, which is among the activities counted.</summary>
    private static (double From, double To)[] Flats(params StoredTrack[] tracks)
    {
        var index = new RouteIndex(Cycling.ToleranceMeters);
        for (var i = 0; i < tracks.Length; i++)
        {
            index.Add(i, tracks[i].Longitudes, tracks[i].Latitudes);
        }
        var profile = TrackProfile.Of(tracks[0])!;
        return [.. FlatFinder.Find(profile, ClimbFinder.Find(profile, Cycling.Climb), index, Cycling.Flat, SegmentSports.FlatActivities).Select(Metres)];
    }

    private static StoredTrack[] Rides(int count, double length, Func<double, (double, double)>? path = null, int firstSeed = 1) =>
        [.. Enumerable.Range(firstSeed, count).Select(seed => Track(length, Flat, path, seed))];

    private static Func<double, (double East, double North)> TurningEastAt(double turn) => d => d <= turn ? (0, d) : (d - turn, turn);

    [Fact]
    public void A_flat_covered_by_three_activities_is_found()
    {
        var (from, to) = Assert.Single(Flats(Rides(3, 4000)));
        Near(0, from);
        Near(4000, to);
    }

    [Fact]
    public void An_activity_without_positions_is_left_out()
    {
        var index = new RouteIndex(Cycling.ToleranceMeters);
        index.Add(1, [], []);
        Assert.Empty(index.At(Longitude, Latitude, (0, 1)));
    }

    [Fact]
    public void Two_activities_are_not_enough() => Assert.Empty(Flats(Rides(2, 4000)));

    [Fact]
    public void The_other_direction_is_another_road() =>
        Assert.Empty(Flats([.. Rides(2, 4000), .. Rides(3, 4000, d => (0, 4000 - d), firstSeed: 10)]));

    [Fact]
    public void A_parallel_road_does_not_count() =>
        Assert.Empty(Flats([.. Rides(2, 4000), .. Rides(3, 4000, d => (80, d), firstSeed: 10)]));

    [Fact]
    public void It_ends_where_routes_part()
    {
        // Ten together for 2.5 km, then three of them go on for as much again
        var flats = Flats([.. Rides(3, 5000), .. Rides(7, 5000, TurningEastAt(2500), 10)]);
        Assert.Equal(2, flats.Length);
        Near(2500, flats[0].To, 200);
        Near(2500, flats[1].From, 200);
        Near(5000, flats[1].To);
    }

    [Fact]
    public void It_begins_where_many_routes_join()
    {
        // Three come from the south, seven join them after 2.5 km
        var flats = Flats([.. Rides(3, 5000), .. Rides(7, 3500, d => d <= 1000 ? (d - 1000, 2500) : (0, 1500 + d), 10)]);
        Assert.Equal(2, flats.Length);
        Near(2500, flats[0].To, 250);
        Near(2500, flats[1].From, 250);
    }

    [Fact]
    public void A_long_one_is_cut_into_equal_parts()
    {
        var flats = Flats(Rides(3, 24_000));
        Assert.Equal(3, flats.Length);
        Assert.All(flats, f => Near(8000, f.To - f.From));
    }

    [Fact]
    public void A_short_one_is_dropped() => Assert.Empty(Flats(Rides(3, 1800)));

    [Fact]
    public void It_ends_where_the_activity_stopped()
    {
        var flats = Flats([Track(5000, Flat, stopAt: 2500), .. Rides(2, 5000, firstSeed: 5)]);
        Assert.Equal(2, flats.Length);
        Near(2500, flats[0].To, 60);
        Near(2500, flats[1].From, 60);
    }

    [Fact]
    public void It_does_not_go_up_a_climb()
    {
        StoredTrack[] rides = [.. Enumerable.Range(1, 3).Select(seed => Track(8000, Legs((3000, 0), (1500, 6)), seed: seed))];
        var flats = Flats(rides);
        Assert.Equal(2, flats.Length);
        Near(3000, flats[0].To, 150);
        Near(4500, flats[1].From, 150);
    }

    [Fact]
    public void Rolling_ground_is_not_flat()
    {
        StoredTrack[] rides = [.. Enumerable.Range(1, 3).Select(seed => Track(6000, d => 300 + 10 * Math.Sin(d / 200), seed: seed))];
        Assert.Empty(Flats(rides));
    }

    [Fact]
    public void A_steady_drag_is_not_flat()
    {
        StoredTrack[] rides = [.. Enumerable.Range(1, 3).Select(seed => Track(6000, Legs((6000, 1.6)), seed: seed))];
        Assert.Empty(Flats(rides));
    }

    [Fact]
    public void A_loop_is_one_lap()
    {
        static (double, double) Circle(double d) => (500 * Math.Cos(d / 500), 500 * Math.Sin(d / 500));
        // 3.1 km a lap, three laps on each of three days
        var flats = Flats(Rides(3, 9400, Circle));
        Assert.NotEmpty(flats);
        Assert.All(flats, f => Assert.InRange(f.To - f.From, 2000, 3300));
    }

    [Fact]
    public void Laps_of_one_activity_are_one_repetition() =>
        Assert.Empty(Flats(Rides(1, 15_000, d => (500 * Math.Cos(d / 500), 500 * Math.Sin(d / 500)))));

    // ----- Nearly the same stretch

    private static SegmentLine Line(double from, double to, int seed = 1, Func<double, (double, double)>? path = null)
    {
        var track = Track(12_000, Flat, path, seed);
        return SegmentGeometry.Cut(track, (int)(from / 10), (int)(to / 10));
    }

    [Theory]
    [InlineData(1000, 4000, true)]
    [InlineData(1500, 4400, true)]
    // 2 km of 3 in common
    [InlineData(2000, 5000, false)]
    // A ramp inside the stretch, and a long stretch around it
    [InlineData(1000, 1500, false)]
    [InlineData(1000, 11_000, false)]
    [InlineData(6000, 9000, false)]
    public void Nearly_the_same_is_most_of_both(double from, double to, bool same)
    {
        Assert.Equal(same, SegmentOverlap.NearlySame(Line(1000, 4000), Line(from, to, seed: 2), Cycling.ToleranceMeters));
        Assert.Equal(same, SegmentOverlap.NearlySame(Line(from, to, seed: 2), Line(1000, 4000), Cycling.ToleranceMeters));
    }

    [Fact]
    public void The_other_direction_is_not_the_same() =>
        Assert.False(SegmentOverlap.NearlySame(Line(1000, 4000), Line(8000, 11_000, 2, d => (0, 12_000 - d)), Cycling.ToleranceMeters));

    [Fact]
    public void The_stretch_cut_from_the_track_is_the_one_found()
    {
        var track = Track(5000, Legs((1500, 0), (2000, 6)));
        var profile = TrackProfile.Of(track)!;
        var line = profile.Cut(track, Assert.Single(ClimbFinder.Find(profile, Cycling.Climb)));
        Near(2000, line.LengthMeters, 200);
        Assert.InRange(SegmentGeometry.AverageGrade(line)!.Value, 5, 6.5);
        Assert.Single(SegmentMatcher.Passes(track, line, Cycling));
    }
}
