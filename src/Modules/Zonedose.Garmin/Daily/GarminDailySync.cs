using System.Text.Json;
using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Api;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// Brings the daily health metrics: for each source, the days from where the
/// last sync stopped (two days earlier: the latest days are still being
/// completed by Garmin, a night's sleep or HRV arrives the next morning) to
/// today; the first time, the last year. Ranges are split to what each
/// endpoint accepts.
///
/// A source Garmin has nothing for (404, no data, a watch without HRV) is
/// simply skipped. If Garmin stops answering, the rest waits for the next
/// sync and the activities already synced stay.
/// </summary>
public sealed class GarminDailySync(GarminDailyStore store, GarminClient garmin, TimeProvider time, ILogger<GarminDailySync> logger)
{
    /// <summary>How far back the first sync goes.</summary>
    public const int FirstSyncDays = 365;

    /// <summary>Days before the latest stored one that are fetched again.</summary>
    public const int RefreshDays = 2;

    /// <summary>Days saved, summed over the sources.</summary>
    /// <exception cref="GarminKeyRejectedException">Garmin refused the token.</exception>
    public async Task<int> SyncAsync(string userId, string token, DateTimeOffset at, CancellationToken ct)
    {
        // Garmin's days are the user's local days; UTC is at most a day off,
        // and the next sync fills the gap
        var today = DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime);
        var latest = await store.LatestDateAsync(userId, ct);
        var from = latest is { } l ? (l.AddDays(-RefreshDays) < today ? l.AddDays(-RefreshDays) : today) : today.AddDays(-FirstSyncDays);
        var saved = 0;
        try
        {
            foreach (var source in GarminDailySource.All)
            {
                for (var start = from; start <= today; start = start.AddDays(source.MaxDays))
                {
                    var end = start.AddDays(source.MaxDays - 1);
                    if (end > today)
                    {
                        end = today;
                    }
                    using var answer = await garmin.GetJsonAsync(token, source.Path(start, end), ct);
                    if (answer is null)
                    {
                        continue;
                    }
                    var days = source.Days(answer.RootElement)
                        .Select(item => (Date: GarminDailySource.DateOf(item), Data: item))
                        .Where(d => d.Date is { } date && date >= start && date <= end)
                        .Select(d => (d.Date!.Value, d.Data.Clone()))
                        .ToList();
                    saved += await store.UpsertAsync(userId, source.Name, days, at, ct);
                }
            }
        }
        catch (GarminUnavailableException exception)
        {
            logger.LogWarning("Garmin daily metrics for user {UserId} stopped: {Reason}", userId, exception.Message);
        }
        return saved;
    }
}
