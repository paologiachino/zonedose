using OrchardCore.Environment.Shell;

namespace Zonedose.Garmin.Sharing;

/// <summary>The module-owned table of sharing consents, named like Orchard's tables for this tenant.</summary>
public static class GarminSharingTable
{
    public static string Name(ShellSettings settings)
    {
        var prefix = settings["TablePrefix"];
        var name = string.IsNullOrEmpty(prefix) ? "zonedose_garmin_sharing" : $"{prefix}_zonedose_garmin_sharing";
        return $"\"{name.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
