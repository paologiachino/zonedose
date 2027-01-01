using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>The module-owned tables of segments and of the passes on them, named like Orchard's tables for this tenant.</summary>
public static class GarminSegmentTable
{
    public static string Name(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_garmin_segments");

    public static string Passes(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_garmin_segment_passes");
}
