using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Keys;

namespace Zonedose.Garmin.Activities;

/// <summary>What one sync did: activities received from Garmin, how many were new, when it ran.</summary>
public sealed record GarminSyncResult(int Fetched, int Added, DateTimeOffset At);

/// <summary>
/// Brings a user's activities from Garmin into Zonedose. Garmin only answers
/// when asked (no push on the personal tier), so this runs on request
/// (POST /api/garmin/sync) and every hour (<see cref="GarminSyncTask"/>).
///
/// The first sync reads the whole history, page by page; later ones start from
/// the day before the latest activity already stored. Rows are upserted, so
/// overlaps are harmless and an activity renamed on Garmin is refreshed.
/// </summary>
public sealed class GarminSync(
    GarminKeyStore keys,
    GarminActivityStore activities,
    GarminClient garmin,
    TimeProvider time,
    ILogger<GarminSync> logger)
{
    public const int PageSize = 100;

    /// <summary>At most 10,000 activities in one sync; the next one continues.</summary>
    public const int MaxPages = 100;

    /// <summary>Syncs the user's activities; null if the user has saved no key.</summary>
    /// <exception cref="GarminKeyRejectedException">Garmin refused the key (expired or revoked).</exception>
    /// <exception cref="GarminUnavailableException">Garmin could not be reached or read.</exception>
    public async Task<GarminSyncResult?> SyncAsync(string userId, CancellationToken ct)
    {
        var key = await keys.GetKeyAsync(userId, ct);
        if (key is null)
        {
            return null;
        }
        var at = time.GetUtcNow();
        try
        {
            var token = await garmin.GetAccessTokenAsync(key, ct);
            var latest = await activities.LatestLocalStartAsync(userId, ct);
            // A day earlier: Garmin filters by the local start date, which can
            // differ from ours around midnight; the upsert absorbs the overlap
            DateOnly? since = latest is { } l ? DateOnly.FromDateTime(l).AddDays(-1) : null;
            int fetched = 0, added = 0;
            for (var page = 0; page < MaxPages; page++)
            {
                var batch = await garmin.SearchActivitiesAsync(token, page * PageSize, PageSize, since, ct);
                fetched += batch.Count;
                added += await activities.UpsertAsync(userId, batch, at, ct);
                if (batch.Count < PageSize)
                {
                    break;
                }
            }
            await keys.RecordSyncAsync(userId, at, null, keyRejected: false, ct);
            logger.LogInformation("Garmin sync for user {UserId}: {Fetched} activities received, {Added} new", userId, fetched, added);
            return new GarminSyncResult(fetched, added, at);
        }
        catch (Exception exception) when (exception is GarminKeyRejectedException or GarminUnavailableException)
        {
            await keys.RecordSyncAsync(userId, at, exception.Message, exception is GarminKeyRejectedException, ct);
            logger.LogWarning("Garmin sync for user {UserId} failed: {Reason}", userId, exception.Message);
            throw;
        }
    }
}
