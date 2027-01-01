using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Daily;
using Zonedose.Garmin.Keys;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Sharing;

namespace Zonedose.Garmin.Accounts;

/// <summary>
/// The tables to empty for a deleted account. Tracks, measures, laps and
/// segment passes are not listed: they go with their activity (ON DELETE CASCADE). A new table with a
/// <c>user_id</c> belongs here, unless it cascades too; the tests check every
/// table of the module.
/// </summary>
internal static class GarminAccountTables
{
    public static string[] All(ShellSettings settings) =>
    [
        GarminActivityTable.Name(settings),
        GarminSegmentTable.Name(settings),
        GarminDailyTable.Name(settings),
        GarminDailyTable.ProgressName(settings),
        GarminSharingTable.Name(settings),
        GarminKeyTable.Name(settings),
    ];
}
