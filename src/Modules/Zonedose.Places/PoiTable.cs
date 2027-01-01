using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Places;

/// <summary>The module-owned tables of the points of interest, named like Orchard's tables for this tenant.</summary>
public static class PoiTable
{
    public static string Name(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_poi");

    public static string ByPlaceIndex(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_poi_by_place");

    /// <summary>The copy of the places of OpenStreetMap.</summary>
    public static string Places(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_places");

    public static string PlacesByPlaceIndex(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_places_by_place");

    /// <summary>The function with the shared ones of everybody: see <see cref="PoiMigrations"/>.</summary>
    public static string SharedFunction(ShellSettings settings) => GarminTrackTable.Quoted(settings, "zonedose_shared_poi");
}
