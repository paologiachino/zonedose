namespace Zonedose.Garmin.Activities;

/// <summary>
/// Zonedose's sport categories, to group Garmin's many activity types
/// (running, trail_running, treadmill_running, road_biking, gravel_cycling,
/// lap_swimming, ...). Ours rather than Garmin's parent types, which put
/// walking under "fitness equipment" or keep hiking apart from walking:
/// a type is matched by the words in its key, in the order below, and what
/// matches nothing is "other". The categories are stable identifiers; the
/// frontend gives them their names.
/// </summary>
public static class GarminSports
{
    public const string Running = "running";
    public const string Cycling = "cycling";
    public const string Swimming = "swimming";
    public const string Walking = "walking";
    public const string Fitness = "fitness";
    public const string Water = "water";
    public const string Winter = "winter";
    public const string Other = "other";

    public static readonly string[] All = [Running, Cycling, Swimming, Walking, Fitness, Water, Winter, Other];

    private static readonly (string Sport, string[] Words)[] Rules =
    [
        // On wheels, not on ice
        (Other, ["inline_skating"]),
        (Swimming, ["swim"]),
        (Running, ["running", "virtual_run", "track_run", "ultra_run", "obstacle_run"]),
        (Cycling, ["cycling", "biking", "bmx", "cyclocross", "mtb", "e_bike", "ebike", "ride"]),
        (Walking, ["walking", "hiking", "mountaineering"]),
        (Winter, ["ski", "snow", "skating"]),
        (Fitness, ["indoor_rowing"]),
        (Water, ["rowing", "kayak", "paddl", "sail", "surf", "boat", "rafting"]),
        (Fitness, ["strength", "cardio", "fitness", "yoga", "pilates", "hiit", "elliptical", "stair", "breathwork",
            "training", "climbing", "boxing", "jump_rope"]),
    ];

    /// <summary>The category of a Garmin activity type key; "other" for an unknown or missing one.</summary>
    public static string Of(string? typeKey)
    {
        if (string.IsNullOrEmpty(typeKey))
        {
            return Other;
        }
        foreach (var (sport, words) in Rules)
        {
            if (words.Any(w => typeKey.Contains(w, StringComparison.OrdinalIgnoreCase)))
            {
                return sport;
            }
        }
        return Other;
    }
}
