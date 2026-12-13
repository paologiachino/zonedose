using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>
/// One pass on a segment. <c>Seconds</c> includes stops, and so does the average
/// speed; <c>Number</c> counts from 1 within the activity. No heart rate: passes
/// are what a leaderboard could show one day, and heart rate is never shared
/// (decision 0004).
/// </summary>
public sealed record SegmentPass(
    int Number,
    DateTimeOffset StartTime,
    double Seconds,
    double MovingSeconds,
    double DistanceMeters,
    double AverageSpeedMps,
    double? AveragePowerWatts);

/// <summary>
/// Finds the passes of a track on a segment. A pass goes from the nearest
/// approach to the segment's start to the nearest approach to its end, covers
/// about the segment's length, and follows its line all the way.
///
/// "Follows" is the Fréchet distance: two people walk the track and the line,
/// each at their own pace but never going back, and must never be farther apart
/// than the tolerance. One measure that refuses a parallel road, a detour, a
/// short cut, the other direction and a stretch covered only in part.
///
/// Distances are measured on a plane touching the segment's start: exact enough
/// over the size of a segment, and far cheaper than on the sphere.
/// </summary>
public static class SegmentMatcher
{
    /// <summary>Track and line are compared at points this far apart.</summary>
    private const double StepMeters = 10;

    /// <summary>The speed at a moment is the average over this long around it, since a single GPS step is noisy.</summary>
    private const double SpeedWindowSeconds = 10;

    private readonly record struct Point(double X, double Y);

    /// <summary>A place on the track: somewhere along the edge from point <c>Edge</c> to the next one.</summary>
    private readonly record struct Position(int Edge, double Fraction)
    {
        public double Order => Edge + Fraction;

        public double In(double[] values) => values[Edge] + Fraction * (values[Edge + 1] - values[Edge]);

        public Point In(Point[] points) => Between(points[Edge], points[Edge + 1], Fraction);
    }

    /// <summary>The passes of the track on the line, in the order they were covered; they never overlap.</summary>
    public static IReadOnlyList<SegmentPass> Passes(StoredTrack track, SegmentLine line, SegmentRules rules)
    {
        if (track.Seconds.Length < 2)
        {
            return [];
        }
        var project = Plane(line.Longitudes[0], line.Latitudes[0]);
        Point[] path = [.. track.Longitudes.Zip(track.Latitudes, project)];
        Point[] shape = [.. line.Longitudes.Zip(line.Latitudes, project)];
        var starts = Crossings(path, shape[0], rules.ToleranceMeters, last: true);
        if (starts.Count == 0)
        {
            return [];
        }
        var ends = Crossings(path, shape[^1], rules.ToleranceMeters, last: false);
        var along = TrackDistance.Along(track);
        var steps = Resample(shape);

        var passes = new List<SegmentPass>();
        var free = 0.0;
        foreach (var end in ends)
        {
            // The latest departure first: someone who went back to the start counts from there
            foreach (var start in starts.Where(s => s.Order >= free && s.Order < end.Order).Reverse())
            {
                var distance = end.In(along) - start.In(along);
                if (Math.Abs(distance - line.LengthMeters) > SegmentSports.LengthTolerance * line.LengthMeters
                    || !Follows(Resample(Part(path, start, end)), steps, rules.ToleranceMeters))
                {
                    continue;
                }
                passes.Add(Measure(track, along, start, end, distance, passes.Count + 1, rules));
                free = end.Order;
                break;
            }
        }
        return passes;
    }

    /// <summary>Longitude and latitude to metres east and north of an origin.</summary>
    private static Func<double, double, Point> Plane(double longitude, double latitude)
    {
        const double perDegree = TrackDistance.EarthRadiusMeters * Math.PI / 180;
        var shrink = Math.Cos(latitude * Math.PI / 180);
        return (lon, lat) => new Point((lon - longitude) * perDegree * shrink, (lat - latitude) * perDegree);
    }

    private static Point Between(Point a, Point b, double fraction) =>
        new(a.X + fraction * (b.X - a.X), a.Y + fraction * (b.Y - a.Y));

    private static double Distance(Point a, Point b) => Math.Sqrt(Squared(a, b));

    private static double Squared(Point a, Point b) => (a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y);

    /// <summary>
    /// Each time the path comes within the tolerance of a place, where it was
    /// nearest. Measured on the edges, not the points, which a watch can record
    /// far apart. Someone standing exactly there is equally near for a while:
    /// <paramref name="last"/> picks the moment they leave rather than arrive.
    /// </summary>
    private static List<Position> Crossings(Point[] path, Point place, double tolerance, bool last)
    {
        var crossings = new List<Position>();
        Position? nearest = null;
        var least = double.MaxValue;
        for (var i = 0; i < path.Length - 1; i++)
        {
            var (a, b) = (path[i], path[i + 1]);
            var length = Squared(a, b);
            var fraction = length == 0
                ? (last ? 1 : 0)
                : Math.Clamp(((place.X - a.X) * (b.X - a.X) + (place.Y - a.Y) * (b.Y - a.Y)) / length, 0, 1);
            var distance = Distance(place, Between(a, b, fraction));
            if (distance > tolerance)
            {
                if (nearest is { } left)
                {
                    crossings.Add(left);
                }
                (nearest, least) = (null, double.MaxValue);
            }
            else if (last ? distance <= least : distance < least)
            {
                (nearest, least) = (new Position(i, fraction), distance);
            }
        }
        if (nearest is { } final)
        {
            crossings.Add(final);
        }
        return crossings;
    }

    private static List<Point> Part(Point[] path, Position from, Position to)
    {
        var part = new List<Point> { from.In(path) };
        part.AddRange(path[(from.Edge + 1)..(to.Edge + 1)]);
        part.Add(to.In(path));
        return part;
    }

    /// <summary>The same path with a point every <see cref="StepMeters"/>, its two ends included.</summary>
    private static Point[] Resample(IReadOnlyList<Point> path)
    {
        var steps = new List<Point> { path[0] };
        var missing = StepMeters;
        for (var i = 1; i < path.Count; i++)
        {
            var (a, b) = (path[i - 1], path[i]);
            var length = Distance(a, b);
            var at = missing;
            for (; at <= length; at += StepMeters)
            {
                steps.Add(Between(a, b, at / length));
            }
            missing = at - length;
        }
        steps.Add(path[^1]);
        return [.. steps];
    }

    /// <summary>
    /// Whether the discrete Fréchet distance is within the tolerance. Row by row,
    /// which steps of the line the two walkers can have reached together; only
    /// the few near the last ones reached are looked at.
    /// </summary>
    private static bool Follows(Point[] path, Point[] line, double tolerance)
    {
        var limit = tolerance * tolerance;
        var before = new bool[line.Length];
        var now = new bool[line.Length];
        int first = 0, reached = -1;
        for (var i = 0; i < path.Length; i++)
        {
            Array.Clear(now);
            int from = -1, to = -1;
            for (var j = first; j < line.Length; j++)
            {
                var previous = j > 0 && now[j - 1];
                if (i > 0 && !previous && j > reached + 1)
                {
                    break;
                }
                var open = i == 0
                    ? j == 0 || previous
                    : previous || before[j] || (j > 0 && before[j - 1]);
                if (open && Squared(path[i], line[j]) <= limit)
                {
                    now[j] = true;
                    from = from < 0 ? j : from;
                    to = j;
                }
                else if (i == 0)
                {
                    break;
                }
            }
            if (to < 0)
            {
                return false;
            }
            (first, reached) = (from, to);
            (before, now) = (now, before);
        }
        return before[^1];
    }

    private static SegmentPass Measure(
        StoredTrack track, double[] along, Position start, Position end, double distance, int number, SegmentRules rules)
    {
        var (from, to) = (start.In(track.Seconds), end.In(track.Seconds));
        double moving = 0, powered = 0, work = 0;
        for (var i = start.Edge; i <= end.Edge; i++)
        {
            var (a, b) = (Math.Max(track.Seconds[i], from), Math.Min(track.Seconds[i + 1], to));
            if (b <= a || Speed(track.Seconds, along, (a + b) / 2) < rules.StoppedBelowMps)
            {
                continue;
            }
            moving += b - a;
            if (track.PowersWatts[i] is { } watts)
            {
                powered += b - a;
                work += watts * (b - a);
            }
        }
        var seconds = to - from;
        return new SegmentPass(number, track.StartedAt.AddSeconds(from), seconds, moving, distance,
            seconds > 0 ? distance / seconds : 0, powered > 0 ? work / powered : null);
    }

    private static double Speed(double[] seconds, double[] along, double moment)
    {
        var from = Math.Max(moment - SpeedWindowSeconds / 2, seconds[0]);
        var to = Math.Min(moment + SpeedWindowSeconds / 2, seconds[^1]);
        return to > from ? (At(seconds, along, to) - At(seconds, along, from)) / (to - from) : 0;
    }

    /// <summary>The distance along the track at a moment within it.</summary>
    private static double At(double[] seconds, double[] along, double moment)
    {
        var i = Array.BinarySearch(seconds, moment);
        if (i >= 0)
        {
            return along[i];
        }
        i = ~i;
        var fraction = (moment - seconds[i - 1]) / (seconds[i] - seconds[i - 1]);
        return along[i - 1] + fraction * (along[i] - along[i - 1]);
    }
}
