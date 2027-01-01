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
/// Where a line covers a segment: metres from the start of the line, and the
/// points of the line that enclose the stretch.
/// </summary>
public sealed record CoveredStretch(double FromMeters, double ToMeters, int FromPoint, int ToPoint);

/// <summary>
/// Finds the passes of a track on a segment. A pass goes from the moment of
/// leaving the segment's start to the moment of reaching its end, covers about
/// the segment's length, and follows its line all the way.
///
/// "Follows" is the Fréchet distance: two people walk the track and the line,
/// each at their own pace but never going back, and must never be farther apart
/// than the tolerance. One measure that refuses a parallel road, a detour, a
/// short cut, the other direction and a stretch covered only in part.
///
/// A planned route has no times, so no passes: the same rule tells which stretches
/// of its line cover the segment.
///
/// Distances are measured on a plane touching the segment's start: exact enough
/// over the size of a segment, and far cheaper than on the sphere.
/// </summary>
public static class SegmentMatcher
{
    /// <summary>Track and line are compared at points this far apart.</summary>
    private const double StepMeters = 10;

    /// <summary>The most points added to a planned line: enough for 1000 km at the full detail.</summary>
    private const int MaxFilledPoints = 100_000;

    /// <summary>The speed at a moment is the average over this long around it, since a single GPS step is noisy.</summary>
    private const double SpeedWindowSeconds = 10;

    /// <summary>
    /// GPS cannot tell apart two moments this much nearer to a place: the first
    /// is taken as the arrival, the last as the departure. Otherwise someone
    /// resting at the end, where the recorded position wanders, would "arrive" at
    /// the random moment it came nearest, minutes later.
    /// </summary>
    private const double SameNearnessMeters = 10;

    /// <summary>Having covered this much in between, two approaches to a place are two visits (two bends of a hairpin road).</summary>
    private const double SameVisitMeters = 20;

    private readonly record struct Point(double X, double Y);

    /// <summary>A place on the track: somewhere along the edge from point <c>Edge</c> to the next one.</summary>
    private readonly record struct Position(int Edge, double Fraction)
    {
        public static Position Start => new(0, 0);

        public double Order => Edge + Fraction;

        public double In(double[] values) => values[Edge] + Fraction * (values[Edge + 1] - values[Edge]);

        public Point In(Point[] points) => Between(points[Edge], points[Edge + 1], Fraction);
    }

    /// <summary>
    /// One stay of the track within the tolerance of a place: from entering to
    /// leaving it, and the moments that can count as the crossing, likeliest first.
    /// </summary>
    private readonly record struct Crossing(int FirstEdge, int LastEdge, IReadOnlyList<Position> Moments);

    /// <summary>The passes of the track on the line, in the order they were covered; they never overlap.</summary>
    public static IReadOnlyList<SegmentPass> Passes(StoredTrack track, SegmentLine line, SegmentRules rules)
    {
        var along = TrackDistance.Along(track);
        return [.. Find(track.Longitudes, track.Latitudes, along, line, rules.ToleranceMeters, SegmentSports.LengthTolerance)
            .Select((s, i) => Measure(track, along, s.From, s.To, s.To.In(along) - s.From.In(along), i + 1, rules))];
    }

    /// <summary>The stretches of a line without times that cover the segment, in order; they never overlap.</summary>
    public static IReadOnlyList<CoveredStretch> Covered(SegmentLine path, SegmentLine line, double toleranceMeters, double lengthTolerance)
    {
        var (longitudes, latitudes, along, edges) = Fill(path);
        return [.. Find(longitudes, latitudes, along, line, toleranceMeters, lengthTolerance)
            .Select(s => new CoveredStretch(
                s.From.In(along), s.To.In(along),
                // An end on a point of the path is that point; one in between, the point before or after
                s.From.Fraction < 1 ? edges[s.From.Edge] : edges[s.From.Edge + 1],
                PointAfter(s.To.Fraction > 0 ? s.To.Edge + 1 : s.To.Edge)))];

        int PointAfter(int i) => i == 0 || edges[i] != edges[i - 1] ? edges[i] : edges[i] + 1;
    }

    /// <summary>
    /// The path with points in between, as close together as a watch records them.
    /// A planner can draw a straight road with its two ends only; out and back on it,
    /// the single edge of each way passes every place as near as the other, and the
    /// two visits could not be told apart. <c>Edges</c> has, for each point, the
    /// point of the path it is on or comes after.
    /// </summary>
    private static (double[] Longitudes, double[] Latitudes, double[] Along, int[] Edges) Fill(SegmentLine path)
    {
        var (longitudes, latitudes, along, edges) = (new List<double>(), new List<double>(), new List<double>(), new List<int>());
        // A line across the world gets longer steps: the work has a limit whatever the file says
        var step = Math.Max(StepMeters, path.LengthMeters / MaxFilledPoints);
        for (var i = 0; i < path.Longitudes.Length; i++)
        {
            var pieces = i < path.Longitudes.Length - 1
                ? Math.Max(1, (int)Math.Ceiling((path.DistancesMeters[i + 1] - path.DistancesMeters[i]) / step))
                : 1;
            for (var piece = 0; piece < pieces; piece++)
            {
                var at = new Position(i, (double)piece / pieces);
                longitudes.Add(piece == 0 ? path.Longitudes[i] : at.In(path.Longitudes));
                latitudes.Add(piece == 0 ? path.Latitudes[i] : at.In(path.Latitudes));
                along.Add(piece == 0 ? path.DistancesMeters[i] : at.In(path.DistancesMeters));
                edges.Add(i);
            }
        }
        return ([.. longitudes], [.. latitudes], [.. along], [.. edges]);
    }

    /// <summary>The stretches of a path that follow the segment all the way, in the order they were covered; they never overlap.</summary>
    private static List<(Position From, Position To)> Find(
        double[] longitudes, double[] latitudes, double[] along, SegmentLine line, double tolerance, double lengthTolerance)
    {
        if (longitudes.Length < 2)
        {
            return [];
        }
        var project = Plane(line.Longitudes[0], line.Latitudes[0]);
        Point[] path = [.. longitudes.Zip(latitudes, project)];
        Point[] shape = [.. line.Longitudes.Zip(line.Latitudes, project)];
        var starts = Crossings(path, along, shape[0], tolerance, departure: true);
        if (starts.Count == 0)
        {
            return [];
        }
        var ends = Crossings(path, along, shape[^1], tolerance, departure: false);
        var steps = Resample(shape);

        bool Covers(Position start, Position end) =>
            Math.Abs(end.In(along) - start.In(along) - line.LengthMeters) <= lengthTolerance * line.LengthMeters
            && Follows(Resample(Part(path, start, end)), steps, tolerance);

        var found = new List<(Position From, Position To)>();
        var free = Position.Start;
        foreach (var end in ends)
        {
            if (FindPass(starts, end, free, Departures, Covers) is not var (from, to))
            {
                continue;
            }
            found.Add((from, to));
            free = to;
        }
        return found;

        // When a new stretch can leave this crossing of the start, not before the last one ended. The next
        // lap of a loop whose end is past its start has already begun by then: it starts right there.
        IEnumerable<Position> Departures(Crossing start)
        {
            foreach (var moment in start.Moments.Where(m => m.Order >= free.Order))
            {
                yield return moment;
            }
            if (found.Count > 0 && start.FirstEdge <= free.Edge && free.Edge <= start.LastEdge
                && Distance(free.In(path), shape[0]) <= tolerance)
            {
                yield return free;
            }
        }
    }

    /// <summary>The first pair of moments that makes a pass ending in this crossing; null if there is none.</summary>
    private static (Position From, Position To)? FindPass(
        List<Crossing> starts, Crossing end, Position free, Func<Crossing, IEnumerable<Position>> departures, Func<Position, Position, bool> covers)
    {
        foreach (var to in end.Moments.Where(m => m.Order > free.Order))
        {
            // The latest departure first: someone who went back to the start counts from there
            for (var i = starts.Count - 1; i >= 0; i--)
            {
                foreach (var from in departures(starts[i]))
                {
                    if (from.Order < to.Order && covers(from, to))
                    {
                        return (from, to);
                    }
                }
            }
        }
        return null;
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
    /// Each time the path comes within the tolerance of a place. Measured on the
    /// edges, not the points, which a watch can record far apart.
    /// </summary>
    private static List<Crossing> Crossings(Point[] path, double[] along, Point place, double tolerance, bool departure)
    {
        var crossings = new List<Crossing>();
        var near = new List<(Position At, double Distance)>();
        for (var i = 0; i < path.Length - 1; i++)
        {
            var (a, b) = (path[i], path[i + 1]);
            var length = Squared(a, b);
            var fraction = length == 0
                ? 0
                : Math.Clamp(((place.X - a.X) * (b.X - a.X) + (place.Y - a.Y) * (b.Y - a.Y)) / length, 0, 1);
            var distance = Distance(place, Between(a, b, fraction));
            if (distance <= tolerance)
            {
                near.Add((new Position(i, fraction), distance));
                if (i < path.Length - 2)
                {
                    continue;
                }
            }
            if (near.Count > 0)
            {
                crossings.Add(new Crossing(near[0].At.Edge, near[^1].At.Edge, Moments(near, along, departure)));
                near.Clear();
            }
        }
        return crossings;
    }

    /// <summary>
    /// The moments of one stay near a place that can count as the crossing: one
    /// for each visit, the first about as near as the nearest of that visit (the
    /// last, for a departure). Visits about as near as the nearest of all come
    /// first, in order of time; the others after, nearest first.
    /// </summary>
    private static List<Position> Moments(List<(Position At, double Distance)> near, double[] along, bool departure)
    {
        var visits = new List<List<(Position At, double Distance)>>();
        for (var i = 0; i < near.Count; i++)
        {
            // Only where it stops getting nearer: on the way to the place every moment is nearer than the last
            if ((i > 0 && near[i - 1].Distance < near[i].Distance) || (i < near.Count - 1 && near[i + 1].Distance < near[i].Distance))
            {
                continue;
            }
            if (visits.Count == 0 || near[i].At.In(along) - visits[^1][^1].At.In(along) > SameVisitMeters)
            {
                visits.Add([]);
            }
            visits[^1].Add(near[i]);
        }
        var chosen = visits.Select(visit =>
        {
            var enough = visit.Min(m => m.Distance) + SameNearnessMeters;
            return departure ? visit.Last(m => m.Distance <= enough) : visit.First(m => m.Distance <= enough);
        }).ToList();
        if (departure)
        {
            chosen.Reverse();
        }
        var nearest = chosen.Min(m => m.Distance) + SameNearnessMeters;
        return [.. chosen.Where(m => m.Distance <= nearest).Concat(chosen.Where(m => m.Distance > nearest).OrderBy(m => m.Distance)).Select(m => m.At)];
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
