using System.Text.Json.Serialization;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Routes.Planning;

/// <summary>
/// A point placed by hand. <c>Straight</c> is about the leg that ends there: a straight line
/// and not the way of the engine. <c>At</c> is its position in the line of the route. <c>Back</c>:
/// the leg is of the way back, which the maps show; only written where it is.
/// <c>Name</c>: the point of interest it is on, as it was called then.
/// </summary>
public sealed record DrawnPoint(
    [property: JsonPropertyName("lon"), JsonRequired] double Longitude,
    [property: JsonPropertyName("lat"), JsonRequired] double Latitude,
    [property: JsonPropertyName("straight"), JsonRequired] bool Straight,
    [property: JsonPropertyName("at"), JsonRequired] int At,
    [property: JsonPropertyName("back"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool Back = false,
    [property: JsonPropertyName("name"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Name = null);

/// <summary>
/// What the page sends of a drawn route: the line on the screen, legs joined, and the points it
/// was drawn with. Nothing is worked out again, so it is checked like the content of a file.
/// </summary>
public static class RouteDrawing
{
    public const int MinPoints = 2;

    public const int MaxPoints = 100;

    /// <summary>As long as the name of a point of interest.</summary>
    public const int MaxNameLength = 100;

    /// <summary>Between two points: the time the engine takes grows with the distance.</summary>
    public const double MaxLegMeters = 100_000;

    /// <summary>The line, or why it cannot be accepted. The reason never quotes a place.</summary>
    public static (SegmentLine? Line, string? Refusal) Read(
        IReadOnlyList<DrawnPoint?>? points, IReadOnlyList<double[]?>? coordinates, IReadOnlyList<double?>? altitudes)
    {
        if (points is not { Count: >= MinPoints and <= MaxPoints })
        {
            return (null, $"points must be {MinPoints} to {MaxPoints}");
        }
        if (coordinates is not { Count: >= 2 and <= GpxReader.MaxPoints })
        {
            return (null, $"coordinates must be 2 to {GpxReader.MaxPoints}");
        }
        if (altitudes?.Count != coordinates.Count)
        {
            return (null, "altitude_m must be as many as the coordinates");
        }
        if (!coordinates.All(c => c is [var longitude, var latitude] && DrawnPlace.IsValid(longitude, latitude)))
        {
            return (null, "coordinates must be [longitude, latitude]");
        }
        if (!points.All(p => p is not null && DrawnPlace.IsValid(p.Longitude, p.Latitude)))
        {
            return (null, "points must be places");
        }
        if (points.Any(p => p!.Name is { } name && (string.IsNullOrWhiteSpace(name) || name.Length > MaxNameLength || name.Any(char.IsControl))))
        {
            return (null, $"the name of a point must have 1 to {MaxNameLength} characters, on one line");
        }
        if (points[0]!.At != 0 || points[^1]!.At != coordinates.Count - 1 || points.Zip(points.Skip(1)).Any(leg => leg.Second!.At <= leg.First!.At))
        {
            return (null, "points must follow the line, from its start to its end");
        }
        if (points.Zip(points.Skip(1)).Any(leg => Meters(leg.First!, leg.Second!) > MaxLegMeters))
        {
            return (null, $"Two points must be at most {MaxLegMeters / 1000} km apart");
        }
        double[] longitudes = [.. coordinates.Select(c => c![0])];
        double[] latitudes = [.. coordinates.Select(c => c![1])];
        var line = new SegmentLine(longitudes, latitudes, [.. altitudes.Select(DrawnPlace.Altitude)], TrackDistance.Along(latitudes, longitudes));
        return line.LengthMeters > 0 ? (line, null) : (null, "The line has no length");
    }

    private static double Meters(DrawnPoint a, DrawnPoint b) =>
        TrackDistance.Along([a.Latitude, b.Latitude], [a.Longitude, b.Longitude])[1];
}
