using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Daily;
using Zonedose.Garmin.Keys;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Activities;

/// <summary>What one sync did: activities received from Garmin, how many were new, tracks stored, days of health metrics saved, when it ran.</summary>
public sealed record GarminSyncResult(int Fetched, int Added, int TracksAdded, int DaysSynced, DateTimeOffset At);

/// <summary>
/// Brings a user's activities from Garmin into Zonedose. Garmin only answers
/// when asked (no push on the personal tier), so this runs on request
/// (POST /api/garmin/sync) and every hour (<see cref="GarminSyncTask"/>).
///
/// The first sync reads the whole history, page by page; later ones start from
/// the day before the latest activity already stored. Rows are upserted, so
/// overlaps are harmless and an activity renamed on Garmin is refreshed.
///
/// Then the GPS tracks: one download per activity (the original FIT file), so
/// only a few per sync, newest first; the hourly sync catches up on the
/// history. If Garmin stops answering, the remaining tracks wait for the next
/// sync and the activities already synced stay.
///
/// Last, the daily health metrics (<see cref="GarminDailySync"/>).
/// </summary>
public sealed class GarminSync(
    GarminKeyStore keys,
    GarminActivityStore activities,
    GarminTrackStore tracks,
    GarminDailySync daily,
    GarminClient garmin,
    TimeProvider time,
    ILogger<GarminSync> logger)
{
    public const int PageSize = 100;

    /// <summary>At most 10,000 activities in one sync; the next one continues.</summary>
    public const int MaxPages = 100;

    /// <summary>Tracks downloaded by a sync the user asked for, so it answers within seconds.</summary>
    public const int TracksPerManualSync = 10;

    /// <summary>Tracks downloaded by the hourly sync, for each user.</summary>
    public const int TracksPerScheduledSync = 100;

    /// <summary>Syncs the user's activities; null if the user has saved no key.</summary>
    /// <exception cref="GarminKeyRejectedException">Garmin refused the key (expired or revoked).</exception>
    /// <exception cref="GarminUnavailableException">Garmin could not be reached or read.</exception>
    public async Task<GarminSyncResult?> SyncAsync(string userId, int maxTracks, CancellationToken ct)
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
            var tracksAdded = await SyncTracksAsync(userId, token, maxTracks, at, ct);
            var days = await daily.SyncAsync(userId, token, at, ct);
            await keys.RecordSyncAsync(userId, at, null, keyRejected: false, ct);
            logger.LogInformation("Garmin sync for user {UserId}: {Fetched} activities received, {Added} new, {Tracks} tracks stored, {Days} days of metrics",
                userId, fetched, added, tracksAdded, days);
            return new GarminSyncResult(fetched, added, tracksAdded, days, at);
        }
        catch (Exception exception) when (exception is GarminKeyRejectedException or GarminUnavailableException)
        {
            await keys.RecordSyncAsync(userId, at, exception.Message, exception is GarminKeyRejectedException, ct);
            logger.LogWarning("Garmin sync for user {UserId} failed: {Reason}", userId, exception.Message);
            throw;
        }
    }

    private async Task<int> SyncTracksAsync(string userId, string token, int max, DateTimeOffset at, CancellationToken ct)
    {
        var stored = 0;
        foreach (var activityId in await tracks.PendingAsync(userId, max, ct))
        {
            byte[]? zip;
            try
            {
                zip = await garmin.DownloadActivityAsync(token, activityId, ct);
            }
            catch (GarminUnavailableException exception)
            {
                logger.LogWarning("Garmin track downloads for user {UserId} stopped: {Reason}", userId, exception.Message);
                break;
            }
            if (zip is null)
            {
                await tracks.MarkAsync(userId, activityId, GarminTrackStore.None, ct);
                continue;
            }
            IReadOnlyList<TrackPoint> points;
            try
            {
                points = FitDecoder.ReadZip(zip);
            }
            catch (FitFormatException exception)
            {
                logger.LogWarning("Garmin activity {ActivityId} of user {UserId}: track unreadable: {Reason}", activityId, userId, exception.Message);
                await tracks.MarkAsync(userId, activityId, GarminTrackStore.Unreadable, ct);
                continue;
            }
            if (await tracks.SaveAsync(userId, activityId, points, at, ct))
            {
                stored++;
            }
        }
        return stored;
    }
}
