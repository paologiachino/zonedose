using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Daily;

/// <summary>The module-owned table of daily health metrics, named like Orchard's tables for this tenant.</summary>
public static class GarminDailyTable
{
    public static string Name(ShellSettings settings) => Quoted(settings, "zonedose_garmin_daily");

    /// <summary>Where each source's sync has got to, per user.</summary>
    public static string ProgressName(ShellSettings settings) => Quoted(settings, "zonedose_garmin_daily_progress");

    private static string Quoted(ShellSettings settings, string table)
    {
        var prefix = settings["TablePrefix"];
        var name = string.IsNullOrEmpty(prefix) ? table : $"{prefix}_{table}";
        return $"\"{name.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
