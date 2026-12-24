using Zonedose.Garmin.Segments;

namespace Zonedose.Routes;

/// <summary>
/// Elevation gain and loss of a planned line, with the method used for segments.
/// That method averages a few consecutive points, as close together as a watch
/// records them; a planner can draw points hundreds of metres apart, and the
/// average would flatten the summits. So the altitude is first read at even steps
/// along the line.
/// </summary>
public static class RouteClimb
{
    private const double StepMeters = 10;

    /// <summary>Longer lines get longer steps: the work has a limit whatever the file says.</summary>
    private const int MaxSteps = 100_000;

    /// <summary>Null with fewer than two points that have an altitude.</summary>
    public static (double Gain, double Loss)? Of(SegmentLine line)
    {
        (double At, double Altitude)[] known = [.. line.DistancesMeters.Zip(line.AltitudesMeters)
            .Where(p => p.Second is not null).Select(p => (p.First, p.Second!.Value))];
        if (known.Length < 2)
        {
            return null;
        }
        var length = known[^1].At - known[0].At;
        var steps = Math.Max(1, (int)Math.Min(MaxSteps, Math.Ceiling(length / StepMeters)));
        var altitudes = new double?[steps + 1];
        var next = 1;
        for (var i = 0; i <= steps; i++)
        {
            var at = known[0].At + length * i / steps;
            while (next < known.Length - 1 && known[next].At < at)
            {
                next++;
            }
            var (a, b) = (known[next - 1], known[next]);
            var fraction = b.At > a.At ? Math.Clamp((at - a.At) / (b.At - a.At), 0, 1) : 1;
            altitudes[i] = a.Altitude + fraction * (b.Altitude - a.Altitude);
        }
        return SegmentGeometry.Climb(altitudes);
    }
}
