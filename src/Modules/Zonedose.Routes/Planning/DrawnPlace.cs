namespace Zonedose.Routes.Planning;

/// <summary>What can be a place on Earth, whoever says it: the engine or the page.</summary>
public static class DrawnPlace
{
    public static bool IsValid(double longitude, double latitude) =>
        double.IsFinite(longitude) && double.IsFinite(latitude) && Math.Abs(longitude) <= 180 && Math.Abs(latitude) <= 90;

    /// <summary>Null for what cannot be an altitude: BRouter writes -8192 where it does not know it.</summary>
    public static double? Altitude(double? meters) => meters is >= -500 and <= 9000 ? meters : null;
}
