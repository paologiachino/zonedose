using Zonedose.Garmin.Segments;

namespace Zonedose.Routes.Planning;

/// <summary>Which ways the engine prefers for each sport: BRouter's own profiles, by name.</summary>
public static class RoutingProfiles
{
    public static string Of(string sport, string? type) => (sport, type) switch
    {
        (SegmentSports.Cycling, "road_biking") => "fastbike",
        (SegmentSports.Cycling, "gravel_cycling") => "gravel",
        (SegmentSports.Cycling, "mountain_biking") => "mtb",
        // Any ride: quiet roads and cycle routes. An e-bike too: no profile knows the motor
        (SegmentSports.Cycling, _) => "trekking",
        // On foot. For skis too: no profile knows the groomed trails, which often follow paths
        _ => "hiking-mountain",
    };
}
