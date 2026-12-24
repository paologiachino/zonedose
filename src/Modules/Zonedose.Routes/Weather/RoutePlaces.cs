using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Routes.Weather;

/// <summary>A place of a route to know the weather of; no elevation when the file had none there.</summary>
public sealed record RoutePlace(IReadOnlyList<string> Roles, double Latitude, double Longitude, double? ElevationMeters, double FromStartMeters);

/// <summary>
/// The places that say most about a route: start, highest point and finish. Those that
/// share the same weather, such as both ends of a loop, are one place with both roles.
/// </summary>
public static class RoutePlaces
{
    public const string Start = "start";
    public const string Highest = "highest";
    public const string Finish = "finish";

    /// <summary>Within both of these, two places are one. Starting values.</summary>
    public const double MergeMeters = 1000;
    public const double MergeHeightMeters = 100;

    /// <summary>The elevations the weather service accepts; outside, they are errors of the file.</summary>
    private const double LowestMeters = -500;
    private const double HighestMeters = 9000;

    /// <summary>In the order met. A shared place is where the first of its roles is, in the order start, highest, finish.</summary>
    public static IReadOnlyList<RoutePlace> Of(SegmentLine line)
    {
        var places = new List<RoutePlace>();
        Add(Start, 0);
        if (HighestPoint(line) is { } top)
        {
            Add(Highest, top);
        }
        Add(Finish, line.Latitudes.Length - 1);
        return [.. places.OrderBy(p => p.FromStartMeters)];

        void Add(string role, int point)
        {
            var place = new RoutePlace([role], line.Latitudes[point], line.Longitudes[point], Elevation(line, point), line.DistancesMeters[point]);
            var same = places.FindIndex(p => AreOne(p, place));
            if (same < 0)
            {
                places.Add(place);
            }
            else
            {
                places[same] = places[same] with { Roles = [.. places[same].Roles, role] };
            }
        }
    }

    private static bool AreOne(RoutePlace a, RoutePlace b) =>
        TrackDistance.Along([a.Latitude, b.Latitude], [a.Longitude, b.Longitude])[1] <= MergeMeters
        && Math.Abs((a.ElevationMeters - b.ElevationMeters) ?? 0) <= MergeHeightMeters;

    private static int? HighestPoint(SegmentLine line)
    {
        int? top = null;
        for (var i = 0; i < line.AltitudesMeters.Length; i++)
        {
            if (Elevation(line, i) is { } elevation && (top is null || elevation > Elevation(line, top.Value)))
            {
                top = i;
            }
        }
        return top;
    }

    private static double? Elevation(SegmentLine line, int point) =>
        line.AltitudesMeters[point] is >= LowestMeters and <= HighestMeters ? line.AltitudesMeters[point] : null;
}
