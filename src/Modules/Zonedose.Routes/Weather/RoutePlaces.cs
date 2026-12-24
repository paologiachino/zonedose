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

    /// <summary>
    /// In the order met. A shared place is where the first of its roles is, in the order start,
    /// highest, finish; its elevation is the top's if it is there, or else the first known: without
    /// one, the service would let any station speak for it.
    /// </summary>
    public static IReadOnlyList<RoutePlace> Of(SegmentLine line)
    {
        var top = HighestPoint(line);
        var places = new List<List<(string Role, int Point)>>();
        Add(Start, 0);
        if (top is not null)
        {
            Add(Highest, top.Value);
        }
        Add(Finish, line.Latitudes.Length - 1);
        return [.. places.Select(Shared).OrderBy(p => p.FromStartMeters)];

        void Add(string role, int point)
        {
            if (places.Find(place => Belongs(line, place, point)) is { } same)
            {
                same.Add((role, point));
            }
            else
            {
                places.Add([(role, point)]);
            }
        }

        RoutePlace Shared(List<(string Role, int Point)> place)
        {
            var at = place[0].Point;
            var elevation = place.Any(p => p.Role == Highest)
                ? Elevation(line, top!.Value)
                : place.Select(p => Elevation(line, p.Point)).FirstOrDefault(e => e is not null);
            return new RoutePlace([.. place.Select(p => p.Role)], line.Latitudes[at], line.Longitudes[at], elevation, line.DistancesMeters[at]);
        }
    }

    /// <summary>Close to the place and as high as one of its points; what has no elevation is as high as any.</summary>
    private static bool Belongs(SegmentLine line, List<(string Role, int Point)> place, int point)
    {
        var at = place[0].Point;
        if (TrackDistance.Along([line.Latitudes[at], line.Latitudes[point]], [line.Longitudes[at], line.Longitudes[point]])[1] > MergeMeters)
        {
            return false;
        }
        var heights = place.Select(p => Elevation(line, p.Point)).OfType<double>().ToList();
        return heights.Count == 0 || Elevation(line, point) is not { } height
            || heights.Any(h => Math.Abs(h - height) <= MergeHeightMeters);
    }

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
