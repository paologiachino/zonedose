using System.Text.Json;
using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Keys;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// The readings within a day (<see cref="GarminCurve"/>), read from Garmin when
/// their page is first opened and then kept. The sync does not bring them: a
/// year would take some 800 requests, and Garmin refuses after about a hundred
/// in an hour.
/// </summary>
public sealed class GarminCurves(GarminDailyStore store, GarminKeyStore keys, GarminClient garmin, TimeProvider time, ILogger<GarminCurves> logger)
{
    /// <summary>A day not over, or just over, is asked again when its answer is older than this.</summary>
    public static readonly TimeSpan RefreshAfter = TimeSpan.FromMinutes(10);

    /// <summary>"Garmin has nothing" is asked again after this: the watch may have been synced late.</summary>
    public static readonly TimeSpan RetryEmptyAfter = TimeSpan.FromDays(1);

    private static readonly JsonElement Nothing = JsonDocument.Parse("null").RootElement.Clone();

    /// <summary>The curve of a day, empty when Garmin has none; null if it is not stored and the user has saved no key.</summary>
    /// <exception cref="GarminKeyRejectedException">Not stored, and Garmin refused the key.</exception>
    /// <exception cref="GarminUnavailableException">Not stored, and Garmin could not be reached or read.</exception>
    public async Task<GarminCurvePoints?> GetAsync(string userId, DateOnly day, GarminCurve curve, CancellationToken ct)
    {
        var now = time.GetUtcNow();
        GarminCurvePoints? stored = null;
        if (await store.AnswerAsync(userId, curve.Source, day, ct) is var (kept, readAt))
        {
            stored = curve.Read(day, kept);
            if (!IsStale(stored, readAt, day, now))
            {
                return stored;
            }
        }
        if (await keys.GetKeyAsync(userId, ct) is not { } key)
        {
            return stored;
        }
        try
        {
            var token = await garmin.GetAccessTokenAsync(key, ct);
            using var answer = await garmin.GetJsonAsync(token, curve.Path(day), ct);
            var data = answer?.RootElement.Clone() ?? Nothing;
            var points = curve.Read(day, data);
            if (points.Points.Count == 0 && stored is { Points.Count: > 0 })
            {
                // Readings do not vanish: an empty answer now is Garmin's hiccup
                return stored;
            }
            await store.UpsertAsync(userId, curve.Source, [(day, data)], now, ct);
            return points;
        }
        catch (Exception exception) when (stored is not null && exception is GarminKeyRejectedException or GarminUnavailableException)
        {
            logger.LogWarning("Garmin {Curve} curve for user {UserId} not refreshed: {Reason}", curve.Name, userId, exception.Message);
            return stored;
        }
    }

    private static bool IsStale(GarminCurvePoints stored, DateTimeOffset readAt, DateOnly day, DateTimeOffset now)
    {
        var readOn = DateOnly.FromDateTime(readAt.UtcDateTime);
        if (stored.Points.Count == 0 && readOn > day)
        {
            return now - readAt >= RetryEmptyAfter;
        }
        // As for the daily metrics: Garmin completes a day within the next two
        return readOn < day.AddDays(GarminDailySync.RefreshDays) && now - readAt >= RefreshAfter;
    }
}
