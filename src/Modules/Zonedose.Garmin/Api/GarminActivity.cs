using System.Text.Json;

namespace Zonedose.Garmin.Api;

/// <summary>
/// One activity of Garmin's activity list (SummarizedActivityDTO): the fields
/// Zonedose uses, plus the whole summary as Garmin sent it, kept for later use.
/// </summary>
public sealed record GarminActivity(
    long Id,
    string? Name,
    string? TypeKey,
    DateTimeOffset StartTime,
    DateTime? StartTimeLocal,
    double? DurationSeconds,
    double? DistanceMeters,
    double? ElevationGainMeters,
    double? AverageHeartRate,
    double? MaxHeartRate,
    double? Calories,
    double? StartLatitude,
    double? StartLongitude,
    JsonElement Summary);
