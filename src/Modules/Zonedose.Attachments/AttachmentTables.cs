using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Attachments;

/// <summary>The module-owned tables, named like Orchard's tables for this tenant.</summary>
public static class AttachmentTables
{
    public static string Photos(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_attachment_photos");

    public static string Posts(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_attachment_posts");

    /// <summary>The index of a table by what its rows are attached to: "activity" or "poi".</summary>
    public static string Index(ShellSettings settings, string table, string on) =>
        GarminTrackTable.Quoted(settings, $"zonedose_attachment_{table}_by_{on}");
}
