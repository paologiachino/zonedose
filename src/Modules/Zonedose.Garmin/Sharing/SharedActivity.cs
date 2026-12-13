using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Sharing;

/// <summary>
/// What other people may see of a public activity (decision 0004): the
/// activity's sport, times, distance, speed, elevation, power, cadence and
/// running dynamics, and its route without the first and last
/// <see cref="PrivacyZoneMeters"/>. Never heart rate or anything derived from it
/// or about the body (calories, Training Effect, load, VO2 max, respiration,
/// Body Battery, Training Stress Score and Intensity Factor, which depend on the
/// person's FTP), never the start position, and not the minimum and maximum
/// elevation, which are computed over the whole activity, privacy zone included.
/// A field added here is shown to others: <c>SharedActivityTests</c> lists them all.
/// </summary>
public sealed record SharedActivity(
    long Id,
    string? Name,
    string? TypeKey,
    string Sport,
    DateTimeOffset StartTime,
    double? DurationSeconds,
    double? DistanceMeters,
    double? ElevationGainMeters,
    double? MovingDurationSeconds,
    double? ElapsedDurationSeconds,
    double? ElevationLossMeters,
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
    IReadOnlyDictionary<int, double>? PowerCurve,
    double?[]? PowerZonesSeconds,
    SharedTrack? Track)
{
    /// <summary>How much of the track is hidden at each end, measured along it: the start is often home.</summary>
    public const double PrivacyZoneMeters = 200;

    public static SharedActivity From(StoredActivity activity, GarminActivityDetails details, StoredTrack? track) => new(
        activity.Id,
        activity.Name,
        activity.TypeKey,
        GarminSports.Of(activity.TypeKey),
        activity.StartTime,
        activity.DurationSeconds,
        activity.DistanceMeters,
        activity.ElevationGainMeters,
        details.MovingDurationSeconds,
        details.ElapsedDurationSeconds,
        details.ElevationLossMeters,
        details.AverageSpeed,
        details.MaxSpeed,
        details.AverageGradeAdjustedSpeed,
        details.AverageRunCadence,
        details.MaxRunCadence,
        details.AverageBikeCadence,
        details.MaxBikeCadence,
        details.AverageStrideLengthCm,
        details.AverageGroundContactMs,
        details.AverageVerticalOscillationCm,
        details.AverageVerticalRatio,
        details.AveragePower,
        details.MaxPower,
        details.NormalizedPower,
        details.PowerCurve,
        details.PowerZonesSeconds,
        track is null ? null : Trim(track));

    /// <summary>
    /// The track without the points closer than the privacy zone to either end,
    /// measured along it: by the watch's distance when it recorded one at every
    /// point, otherwise by the great-circle distance between consecutive points.
    /// Null when fewer than two points are left (a track under about 400 m).
    /// </summary>
    private static SharedTrack? Trim(StoredTrack track)
    {
        // The watch's distance counts from the start of the recording, so a first
        // GPS fix taken later starts the zone earlier on the route: the safer side
        var along = TrackDistance.Along(track);
        if (along.Length == 0)
        {
            return null;
        }
        var total = along[^1];
        int[] kept = [.. Enumerable.Range(0, along.Length)
            .Where(i => along[i] >= PrivacyZoneMeters && along[i] <= total - PrivacyZoneMeters)];
        if (kept.Length < 2)
        {
            return null;
        }
        T[] Pick<T>(T[] values) => [.. kept.Select(i => values[i])];
        return new SharedTrack(
            track.StartedAt,
            Pick(track.Longitudes),
            Pick(track.Latitudes),
            Pick(track.Seconds),
            Pick(track.AltitudesMeters),
            Pick(track.DistancesMeters),
            Pick(track.SpeedsMetersPerSecond),
            Pick(track.PowersWatts),
            Pick(track.CadencesRpm));
    }
}

/// <summary>A shared track, trimmed of its privacy zone; the arrays stay aligned, heart rate is not among them.</summary>
public sealed record SharedTrack(
    DateTimeOffset StartedAt,
    double[] Longitudes,
    double[] Latitudes,
    double[] Seconds,
    double?[] AltitudesMeters,
    double?[] DistancesMeters,
    double?[] SpeedsMetersPerSecond,
    int?[] PowersWatts,
    double?[] CadencesRpm);
