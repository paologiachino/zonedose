using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Routes;

/// <summary>The module-owned table of planned routes, named like Orchard's tables for this tenant.</summary>
public static class RouteTable
{
    public static string Name(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_routes");

    public static string ByUserIndex(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_routes_by_user");
}
