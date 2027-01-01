using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>A stretch of a track, from one step of its profile to another, both included.</summary>
public readonly record struct Stretch(int From, int To)
{
    public double LengthMeters => (To - From) * TrackProfile.StepMeters;
}

/// <summary>
/// A track brought to one step every 10 m of distance, whatever the watch
/// recorded: the finders can then count steps instead of measuring.
/// </summary>
public sealed class TrackProfile
{
    public const double StepMeters = 10;

    /// <summary>Taking this long over one step is a stop.</summary>
    private const double StopSeconds = 30;

    private readonly double[] _along;

    private TrackProfile(double[] along, double[] longitudes, double[] latitudes, double[] altitudes, bool[] stops) =>
        (_along, Longitudes, Latitudes, AltitudesMeters, StopsAfter) = (along, longitudes, latitudes, altitudes, stops);

    public double[] Longitudes { get; }

    public double[] Latitudes { get; }

    /// <summary>Averaged with the steps beside, to take the edge off the errors of the altimeter.</summary>
    public double[] AltitudesMeters { get; }

    /// <summary>Whether the person stopped between a step and the next.</summary>
    public bool[] StopsAfter { get; }

    public int Last => Longitudes.Length - 1;

    /// <summary>Null when the track is shorter than a step or has no altitude at most of its points.</summary>
    public static TrackProfile? Of(StoredTrack track)
    {
        var along = TrackDistance.Along(track);
        for (var i = 1; i < along.Length; i++)
        {
            along[i] = Math.Max(along[i], along[i - 1]);
        }
        int[] known = [.. Enumerable.Range(0, along.Length).Where(i => track.AltitudesMeters[i] is not null)];
        if (along.Length < 2 || along[^1] - along[0] < StepMeters || known.Length * 2 < along.Length)
        {
            return null;
        }
        var count = (int)((along[^1] - along[0]) / StepMeters) + 1;
        double[] places = [.. Enumerable.Range(0, count).Select(s => along[0] + s * StepMeters)];
        var seconds = At(places, along, track.Seconds);
        var altitudes = At(places, [.. known.Select(i => along[i])], [.. known.Select(i => track.AltitudesMeters[i]!.Value)]);
        return new TrackProfile(
            along, At(places, along, track.Longitudes), At(places, along, track.Latitudes),
            [.. altitudes.Select((_, i) => altitudes[Math.Max(i - 1, 0)..(Math.Min(i + 1, count - 1) + 1)].Average())],
            [.. seconds.Select((s, i) => i + 1 < count && seconds[i + 1] - s > StopSeconds)]);
    }

    /// <summary>The way the track is heading at a step, as a unit vector east and north; zero if it stands still.</summary>
    public (double East, double North) Heading(int step)
    {
        var (a, b) = (Math.Max(step - 2, 0), Math.Min(step + 2, Last));
        return RouteIndex.Direction(Longitudes[a], Latitudes[a], Longitudes[b], Latitudes[b]);
    }

    /// <summary>The line of a stretch, with the points the watch recorded.</summary>
    public SegmentLine Cut(StoredTrack track, Stretch stretch)
    {
        // The last point at the start and the first at the end, so a rest there stays out
        var from = Array.FindLastIndex(_along, d => d <= _along[0] + stretch.From * StepMeters);
        var to = Array.FindIndex(_along, d => d >= _along[0] + stretch.To * StepMeters);
        return SegmentGeometry.Cut(track, from, to);
    }

    /// <summary>The values at some distances, in order, between those known at others; beyond the first and the last, theirs.</summary>
    private static double[] At(double[] places, double[] along, double[] values)
    {
        var result = new double[places.Length];
        var next = 0;
        for (var p = 0; p < places.Length; p++)
        {
            while (next < along.Length && along[next] < places[p])
            {
                next++;
            }
            result[p] = next == 0 ? values[0]
                : next == along.Length ? values[^1]
                : values[next - 1] + (places[p] - along[next - 1]) / (along[next] - along[next - 1]) * (values[next] - values[next - 1]);
        }
        return result;
    }
}
