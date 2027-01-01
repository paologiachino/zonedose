using OrchardCore.Environment.Shell;

namespace Zonedose.Accounts.Profile;

/// <summary>The module-owned table of profile photos, named like Orchard's tables for this tenant.</summary>
public static class ProfilePhotoTable
{
    public static string Name(ShellSettings settings)
    {
        var prefix = settings["TablePrefix"];
        var name = string.IsNullOrEmpty(prefix) ? "zonedose_profile_photos" : $"{prefix}_zonedose_profile_photos";
        return $"\"{name.Replace("\"", "", StringComparison.Ordinal)}\"";
    }
}
