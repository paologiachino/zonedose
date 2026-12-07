using System.Text.Json;
using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Api;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// Brings the daily health metrics: for each source, the days from where that
/// source's last sync stopped (two days earlier: the latest days are still
/// being completed by Garmin, a night's sleep or HRV arrives the next morning)
/// to today; for a source with nothing stored yet, the last year. Ranges are
/// split to what each endpoint accepts and read oldest first, so a sync cut
/// short (Garmin busy, 429) leaves each source complete up to where it
/// stopped, and the next one resumes from there.
///
/// Each source keeps its own place, recorded after every range read (with
/// data or not): with one date for all of them, an interrupted first sync
/// would leave the sources after the interruption with only their latest
/// days, never the year before; and a source Garmin has nothing for would
/// be read for a whole year at every sync.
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
        var latest = await store.SyncedToAsync(userId, ct);
        var saved = 0;
        try
        {
            foreach (var source in GarminDailySource.All)
            {
                var from = latest.TryGetValue(source.Name, out var l)
                    ? (l.AddDays(-RefreshDays) < today ? l.AddDays(-RefreshDays) : today)
                    : today.AddDays(-FirstSyncDays);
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
                        await store.MarkSyncedAsync(userId, source.Name, end, ct);
                        continue;
                    }
                    var days = source.Days(answer.RootElement)
                        .Select(item => (Date: GarminDailySource.DateOf(item), Data: item))
                        .Where(d => d.Date is { } date && date >= start && date <= end)
                        .Select(d => (d.Date!.Value, d.Data.Clone()))
                        .ToList();
                    saved += await store.UpsertAsync(userId, source.Name, days, at, ct);
                    await store.MarkSyncedAsync(userId, source.Name, end, ct);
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
