using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Tracks;

/// <summary>The module-owned table of GPS tracks, named like Orchard's tables for this tenant.</summary>
public static class GarminTrackTable
{
    public static string Name(ShellSettings settings) => Quoted(settings, "zonedose_garmin_tracks");

    /// <summary>The measures over time of the activities without a track.</summary>
    public static string Measures(ShellSettings settings) => Quoted(settings, "zonedose_garmin_measures");

    /// <summary>The laps of the activities, with a track or without.</summary>
    public static string Laps(ShellSettings settings) => Quoted(settings, "zonedose_garmin_laps");

    /// <summary>Another name with the tenant's prefix (an index), quoted.</summary>
    public static string Quoted(ShellSettings settings, string name)
    {
        var prefix = settings["TablePrefix"];
        var full = string.IsNullOrEmpty(prefix) ? name : $"{prefix}_{name}";
        return $"\"{full.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
