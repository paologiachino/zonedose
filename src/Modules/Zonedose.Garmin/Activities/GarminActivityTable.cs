using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Activities;

/// <summary>The module-owned table of Garmin activities, named like Orchard's tables for this tenant.</summary>
public static class GarminActivityTable
{
    public static string Name(ShellSettings settings)
    {
        var prefix = settings["TablePrefix"];
        var name = string.IsNullOrEmpty(prefix) ? "zonedose_garmin_activities" : $"{prefix}_zonedose_garmin_activities";
        return $"\"{name.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
