using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>The line of a segment, point by point (the arrays are aligned); distances start at 0.</summary>
public sealed record SegmentLine(double[] Longitudes, double[] Latitudes, double?[] AltitudesMeters, double[] DistancesMeters)
{
    public double LengthMeters => DistancesMeters[^1];
}

/// <summary>Cutting a segment out of a track, and the figures of its line.</summary>
public static class SegmentGeometry
{
    /// <summary>Points in the moving average that smooths the altitude.</summary>
    private const int ClimbWindow = 7;

    /// <summary>Altitude changes smaller than this are noise, not climbing.</summary>
    private const double ClimbThresholdMeters = 2;

    /// <summary>The stretch between two points of a track, both included.</summary>
    public static SegmentLine Cut(StoredTrack track, int from, int to)
    {
        var along = TrackDistance.Along(track);
        var stretch = from..(to + 1);
        return new SegmentLine(
            track.Longitudes[stretch],
            track.Latitudes[stretch],
            track.AltitudesMeters[stretch],
            [.. along[stretch].Select(d => d - along[from])]);
    }

    /// <summary>Average grade in percent, from the altitudes at the two ends; null without them.</summary>
    public static double? AverageGrade(SegmentLine line) =>
        line.LengthMeters > 0 ? 100 * (line.AltitudesMeters[^1] - line.AltitudesMeters[0]) / line.LengthMeters : null;

    /// <summary>
    /// Elevation gain and loss: the altitude is smoothed, then only changes of at
    /// least the threshold from the last counted level add up. Null with fewer
    /// than two values. The same method as <c>smoothedClimb</c> in the frontend's
    /// <c>elevation.ts</c>, so a segment shows what the elevation profile showed
    /// when the stretch was selected: change them together.
    /// </summary>
    public static (double Gain, double Loss)? Climb(double?[] altitudes)
    {
        double[] values = [.. altitudes.Where(a => a is not null).Select(a => a!.Value)];
        if (values.Length < 2)
        {
            return null;
        }
        double Smooth(int i)
        {
            // The window narrows evenly at the ends, so the first and last values stay as measured
            var reach = Math.Min(ClimbWindow / 2, Math.Min(i, values.Length - 1 - i));
            return values[(i - reach)..(i + reach + 1)].Average();
        }
        double level = Smooth(0), gain = 0, loss = 0;
        for (var i = 1; i < values.Length; i++)
        {
            var change = Smooth(i) - level;
            if (Math.Abs(change) < ClimbThresholdMeters)
            {
                continue;
            }
            gain += Math.Max(change, 0);
            loss += Math.Max(-change, 0);
            level += change;
        }
        return (gain, loss);
    }
}
