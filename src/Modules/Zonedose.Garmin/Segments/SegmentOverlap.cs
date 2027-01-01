namespace Zonedose.Garmin.Segments;

/// <summary>Whether two segments are nearly the same stretch, in the same direction.</summary>
public static class SegmentOverlap
{
    /// <summary>The part in common must be at least this much of both, so a ramp is not the long climb it belongs to.</summary>
    private const double Common = 0.7;

    /// <summary>
    /// A loop started from another point is the same loop: what counts is the
    /// ground in common, not where each begins.
    /// </summary>
    public static bool NearlySame(SegmentLine a, SegmentLine b, double toleranceMeters) =>
        // Cheap, and enough to leave out most pairs: neither can hold 70% of one much longer
        Math.Min(a.LengthMeters, b.LengthMeters) >= Common * 0.9 * Math.Max(a.LengthMeters, b.LengthMeters)
        && On(a, b, toleranceMeters) >= Common && On(b, a, toleranceMeters) >= Common;

    /// <summary>How much of a line is on another, from 0 to 1.</summary>
    private static double On(SegmentLine line, SegmentLine other, double toleranceMeters)
    {
        var index = new RouteIndex(toleranceMeters);
        index.Add(0, other.Longitudes, other.Latitudes);
        var points = RouteIndex.Spaced(line.Longitudes, line.Latitudes);
        var on = 0;
        for (var i = 0; i < points.Count; i++)
        {
            var (before, after) = (points[Math.Max(i - 1, 0)], points[Math.Min(i + 1, points.Count - 1)]);
            var heading = RouteIndex.Direction(before.Longitude, before.Latitude, after.Longitude, after.Latitude);
            on += index.At(points[i].Longitude, points[i].Latitude, heading).Count;
        }
        return (double)on / points.Count;
    }
}
