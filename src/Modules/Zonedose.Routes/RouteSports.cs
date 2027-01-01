using Zonedose.Garmin.Segments;

namespace Zonedose.Routes;

/// <summary>The sports a route can have. The person chooses: the file does not say it reliably.</summary>
public static class RouteSports
{
    /// <summary>Any sport without segments.</summary>
    public const string Other = "other";

    public static readonly string[] All = [.. SegmentSports.All, Other];

    /// <summary>
    /// The kinds of each sport, for a person who wants to say it: Garmin's activity types, so
    /// that a route can be compared with the activities. Hiking has one kind only.
    /// </summary>
    private static readonly Dictionary<string, string[]> Types = new()
    {
        [SegmentSports.Cycling] = ["road_biking", "gravel_cycling", "mountain_biking", "e_bike_fitness"],
        [SegmentSports.CrossCountrySkiing] = ["cross_country_classic_skiing", "skate_skiing"],
        [SegmentSports.Hiking] = [],
        [Other] = ["street_running", "trail_running", "walking", "snow_shoe", "backcountry_skiing"],
    };

    /// <summary>The types a route of a sport can have.</summary>
    public static IReadOnlyList<string> TypesOf(string sport) => Types[sport];

    /// <summary>None at all, null or empty, is right for every sport.</summary>
    public static bool IsTypeOf(string sport, string? type) => string.IsNullOrEmpty(type) || TypesOf(sport).Contains(type);

    /// <summary>Why a sport with a type cannot be accepted; null if it can.</summary>
    public static string? Refusal(string? sport, string? type)
    {
        if (!All.Contains(sport))
        {
            return $"sport must be one of {string.Join(", ", All)}";
        }
        if (IsTypeOf(sport!, type))
        {
            return null;
        }
        return TypesOf(sport!) is { Count: > 0 } types ? $"type must be empty or one of {string.Join(", ", types)}" : $"{sport} has no types";
    }

    /// <summary>
    /// Whether segments are looked for: not on a ride with a motor, since such activities
    /// do not count for the segments either.
    /// </summary>
    public static bool HasSegments(string sport, string? type) =>
        SegmentSports.All.Contains(sport) && (type is null || SegmentSports.Of(type) == sport);
}
