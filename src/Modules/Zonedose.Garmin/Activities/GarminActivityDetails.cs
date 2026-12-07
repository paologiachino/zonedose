using System.Text.Json;

namespace Zonedose.Garmin.Activities;

/// <summary>
/// The figures of an activity beyond the list's, read from Garmin's summary
/// (SummarizedActivityDTO) as it was stored at sync: nothing is fetched again,
/// and a field Garmin did not send (no power meter, a swim) stays null.
/// Units are Garmin's: metres, seconds, metres per second, watts; stride
/// length and vertical oscillation in centimetres, ground contact in milliseconds.
/// </summary>
public sealed record GarminActivityDetails(
    double? MovingDurationSeconds,
    double? ElapsedDurationSeconds,
    double? ElevationLossMeters,
    double? MinElevationMeters,
    double? MaxElevationMeters,
    double? AverageSpeed,
    double? MaxSpeed,
    double? AverageGradeAdjustedSpeed,
    double? AverageRunCadence,
    double? MaxRunCadence,
    double? AverageBikeCadence,
    double? MaxBikeCadence,
    double? AverageStrideLengthCm,
    double? AverageGroundContactMs,
    double? AverageVerticalOscillationCm,
    double? AverageVerticalRatio,
    double? AveragePower,
    double? MaxPower,
    double? NormalizedPower,
    double? TrainingStressScore,
    double? IntensityFactor,
    double? AerobicTrainingEffect,
    double? AnaerobicTrainingEffect,
    string? TrainingEffectLabel,
    double? TrainingLoad,
    double? Vo2Max,
    double? AverageRespirationRate,
    double? BodyBatteryChange,
    double?[]? HeartRateZonesSeconds,
    double?[]? PowerZonesSeconds,
    IReadOnlyDictionary<int, double>? PowerCurve)
{
    /// <summary>The durations, in seconds, of Garmin's best average power fields (maxAvgPower_N).</summary>
    public static readonly int[] PowerCurveSeconds = [1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 18000];

    public static GarminActivityDetails From(JsonElement s)
    {
        var curve = PowerCurveSeconds
            .Select(seconds => (seconds, watts: Number(s, $"maxAvgPower_{seconds}")))
            .Where(p => p.watts is not null)
            .ToDictionary(p => p.seconds, p => p.watts!.Value);
        return new(
            Number(s, "movingDuration"),
            Number(s, "elapsedDuration"),
            Number(s, "elevationLoss"),
            Number(s, "minElevation"),
            Number(s, "maxElevation"),
            Number(s, "averageSpeed"),
            Number(s, "maxSpeed"),
            Number(s, "avgGradeAdjustedSpeed"),
            Number(s, "averageRunningCadenceInStepsPerMinute"),
            Number(s, "maxRunningCadenceInStepsPerMinute"),
            Number(s, "averageBikingCadenceInRevPerMinute"),
            Number(s, "maxBikingCadenceInRevPerMinute"),
            Number(s, "avgStrideLength"),
            Number(s, "avgGroundContactTime"),
            Number(s, "avgVerticalOscillation"),
            Number(s, "avgVerticalRatio"),
            Number(s, "avgPower"),
            Number(s, "maxPower"),
            Number(s, "normPower"),
            Number(s, "trainingStressScore"),
            Number(s, "intensityFactor"),
            Number(s, "aerobicTrainingEffect"),
            Number(s, "anaerobicTrainingEffect"),
            Text(s, "trainingEffectLabel"),
            Number(s, "activityTrainingLoad"),
            Number(s, "vO2MaxValue"),
            Number(s, "avgRespirationRate"),
            Number(s, "differenceBodyBattery"),
            Zones(s, "hrTimeInZone_", 5),
            Zones(s, "powerTimeInZone_", 7),
            curve.Count == 0 ? null : curve);
    }

    /// <summary>Seconds in each zone, zone 1 first; null if Garmin sent none of them.</summary>
    private static double?[]? Zones(JsonElement s, string prefix, int count)
    {
        double?[] zones = [.. Enumerable.Range(1, count).Select(i => Number(s, prefix + i))];
        return zones.All(z => z is null) ? null : zones;
    }

    private static double? Number(JsonElement s, string name) =>
        s.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    private static string? Text(JsonElement s, string name) =>
        s.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
