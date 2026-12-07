using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Daily;

/// <summary>The module-owned table of daily health metrics, named like Orchard's tables for this tenant.</summary>
public static class GarminDailyTable
{
    public static string Name(ShellSettings settings)
    {
        var prefix = settings["TablePrefix"];
        var name = string.IsNullOrEmpty(prefix) ? "zonedose_garmin_daily" : $"{prefix}_zonedose_garmin_daily";
        return $"\"{name.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
