using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Keys;

/// <summary>The module-owned table of Garmin keys, named like Orchard's tables for this tenant.</summary>
public static class GarminKeyTable
{
    public static string Name(ShellSettings settings)
    {
        var prefix = settings["TablePrefix"];
        var name = string.IsNullOrEmpty(prefix) ? "zonedose_garmin_keys" : $"{prefix}_zonedose_garmin_keys";
        return $"\"{name.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
