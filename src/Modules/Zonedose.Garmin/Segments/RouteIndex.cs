using System.Runtime.InteropServices;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>
/// Where activities went and in which direction, in memory: answers which ones
/// passed by a place. A grid of square cells, each listing the points in it, so
/// a question looks at nine cells and not at every track.
/// </summary>
public sealed class RouteIndex(double toleranceMeters)
{
    private const double MetersPerDegree = TrackDistance.EarthRadiusMeters * Math.PI / 180;

    /// <summary>Tracks are kept as points this far apart.</summary>
    private const double SpacingMeters = 25;

    /// <summary>Two headings less than 60 degrees apart are the same direction (cosine).</summary>
    private const double SameDirection = 0.5;

    /// <summary>A place on a track can be half a spacing from the nearest point kept, besides the tolerance.</summary>
    private readonly double _reach = Math.Sqrt(toleranceMeters * toleranceMeters + SpacingMeters * SpacingMeters / 4);

    private readonly Dictionary<(int Row, int Column), List<Entry>> _cells = [];

    private readonly record struct Entry(long Id, double Longitude, double Latitude, float East, float North);

    /// <summary>Adds the track of an activity.</summary>
    public void Add(long id, double[] longitudes, double[] latitudes)
    {
        if (longitudes.Length == 0)
        {
            return;
        }
        var kept = Spaced(longitudes, latitudes);
        for (var i = 0; i < kept.Count; i++)
        {
            var (before, after) = (kept[Math.Max(i - 1, 0)], kept[Math.Min(i + 1, kept.Count - 1)]);
            Add(id, kept[i].Longitude, kept[i].Latitude, Direction(before.Longitude, before.Latitude, after.Longitude, after.Latitude));
        }
    }

    /// <summary>Adds one place with its heading.</summary>
    public void Add(long id, double longitude, double latitude, (double East, double North) heading)
    {
        var row = Row(latitude);
        ref var cell = ref CollectionsMarshal.GetValueRefOrAddDefault(_cells, (row, Column(longitude, row)), out _);
        (cell ??= []).Add(new Entry(id, longitude, latitude, (float)heading.East, (float)heading.North));
    }

    /// <summary>What was added near a place going the same way.</summary>
    public IReadOnlySet<long> At(double longitude, double latitude, (double East, double North) heading)
    {
        var found = new HashSet<long>();
        var row = Row(latitude);
        for (var r = row - 1; r <= row + 1; r++)
        {
            var column = Column(longitude, r);
            for (var c = column - 1; c <= column + 1; c++)
            {
                if (!_cells.TryGetValue((r, c), out var cell))
                {
                    continue;
                }
                foreach (var entry in cell)
                {
                    if (entry.East * heading.East + entry.North * heading.North >= SameDirection
                        && Distance(longitude, latitude, entry.Longitude, entry.Latitude) <= _reach)
                    {
                        found.Add(entry.Id);
                    }
                }
            }
        }
        return found;
    }

    /// <summary>The unit vector east and north from one place to another; zero if they are the same.</summary>
    public static (double East, double North) Direction(double lon1, double lat1, double lon2, double lat2)
    {
        var (east, north) = Offset(lon1, lat1, lon2, lat2);
        var length = Math.Sqrt(east * east + north * north);
        return length > 0 ? (east / length, north / length) : (0, 0);
    }

    /// <summary>
    /// The track as points a spacing apart in a straight line, not along the
    /// track: the wandering of the position during a stop leaves no points.
    /// </summary>
    internal static List<(double Longitude, double Latitude)> Spaced(double[] longitudes, double[] latitudes)
    {
        var kept = new List<(double Longitude, double Latitude)> { (longitudes[0], latitudes[0]) };
        for (var i = 1; i < longitudes.Length; i++)
        {
            var (lon, lat) = kept[^1];
            var distance = Distance(lon, lat, longitudes[i], latitudes[i]);
            // A watch can record points far apart: fill in between
            for (var d = SpacingMeters; d <= distance; d += SpacingMeters)
            {
                kept.Add((lon + d / distance * (longitudes[i] - lon), lat + d / distance * (latitudes[i] - lat)));
            }
        }
        return kept;
    }

    private static double Distance(double lon1, double lat1, double lon2, double lat2)
    {
        var (east, north) = Offset(lon1, lat1, lon2, lat2);
        return Math.Sqrt(east * east + north * north);
    }

    private static (double East, double North) Offset(double lon1, double lat1, double lon2, double lat2) =>
        ((lon2 - lon1) * MetersPerDegree * Math.Cos(lat1 * Math.PI / 180), (lat2 - lat1) * MetersPerDegree);

    private int Row(double latitude) => (int)Math.Floor(latitude * MetersPerDegree / _reach);

    /// <summary>Columns are as wide as rows are high, at the latitude of the row.</summary>
    private int Column(double longitude, int row) =>
        (int)Math.Floor(longitude * MetersPerDegree * Math.Cos(row * _reach / MetersPerDegree * Math.PI / 180) / _reach);
}
