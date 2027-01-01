using Microsoft.Extensions.Logging;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Daily;
using Zonedose.Garmin.Keys;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Activities;

/// <summary>
/// What one sync did: activities received from Garmin, how many were new, changed
/// on Garmin, or deleted there (full syncs only), tracks stored, days of health
/// metrics saved, when it ran, and whether it read the whole history.
/// </summary>
public sealed record GarminSyncResult(int Fetched, int Added, int Updated, int Removed, int TracksAdded, int DaysSynced, DateTimeOffset At, bool Full);

/// <summary>
/// Brings a user's activities from Garmin into Zonedose. Garmin only answers
/// when asked (no push on the personal tier), so this runs on request
/// (POST /api/garmin/sync) and every hour (<see cref="GarminSyncTask"/>).
///
/// An incremental sync starts from the day before the latest activity already
/// stored: cheap, but blind to what changed on Garmin in older activities.
/// A full sync reads the whole history, page by page: the first one, every
/// sync the user asks for, and the hourly sync once a day (at
/// <see cref="FullSyncHourUtc"/>). Rows are upserted, so an activity renamed,
/// moved to another sport or trimmed on Garmin is refreshed; and when the list
/// was read to the end, the activities missing from it were deleted on Garmin
/// and are deleted here too. The Personal API has no "changed since" query,
/// so a full read is the only way to see those changes.
///
/// Garmin pages by offset: an activity deleted on Garmin while the pages are
/// read can make the next page skip one, which would then be deleted here and
/// added back by the next full sync. Rare and self-healing, so accepted. An
/// empty list never deletes anything: a glitch is likelier than a user who
/// deleted every activity.
///
/// Then the daily health metrics (<see cref="GarminDailySync"/>), and last the
/// GPS tracks, or the measures of the activities without one: one download
/// per activity (the original FIT file), so only a
/// few per sync, newest first; the hourly sync catches up on the history.
/// Garmin limits how many requests a user makes (it answered 429 after about
/// a hundred in an hour), so the order matters: the metrics take a handful of
/// requests and come first, and the tracks get a budget that leaves room for
/// the rest. Each stored track is at once compared with the user's segments
/// (<see cref="SegmentExaminer"/>). If Garmin stops answering, what remains waits for the next sync
/// and what was already synced stays. Files read before Zonedose kept the laps
/// are downloaded again for those alone, after the files never read.
/// </summary>
public sealed class GarminSync(
    GarminKeyStore keys,
    GarminActivityStore activities,
    GarminTrackStore tracks,
    GarminDailySync daily,
    SegmentExaminer segments,
    GarminClient garmin,
    TimeProvider time,
    ILogger<GarminSync> logger)
{
    public const int PageSize = 100;

    /// <summary>At most 10,000 activities in one sync; the next one continues.</summary>
    public const int MaxPages = 100;

    /// <summary>Files downloaded by a sync the user asked for, so it answers within seconds.</summary>
    public const int TracksPerManualSync = 10;

    /// <summary>
    /// Files downloaded by the hourly sync, for each user: half of what Garmin
    /// seems to allow in an hour, so the activity list and the daily metrics
    /// still get through, and a few hundred files to fetch again take a day.
    /// </summary>
    public const int TracksPerScheduledSync = 50;

    /// <summary>The UTC hour whose scheduled run reads the whole history: a quiet one.</summary>
    public const int FullSyncHourUtc = 3;

    /// <summary>Syncs the user's activities, all of them if <paramref name="full"/>; null if the user has saved no key, or the account was deleted meanwhile.</summary>
    /// <exception cref="GarminKeyRejectedException">Garmin refused the key (expired or revoked).</exception>
    /// <exception cref="GarminUnavailableException">Garmin could not be reached or read.</exception>
    public async Task<GarminSyncResult?> SyncAsync(string userId, int maxTracks, bool full, CancellationToken ct)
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
            full |= latest is null;
            DateOnly? since = !full && latest is { } l ? DateOnly.FromDateTime(l).AddDays(-1) : null;
            int fetched = 0, added = 0, updated = 0, removed = 0;
            var seen = new HashSet<long>();
            var complete = false;
            for (var page = 0; page < MaxPages; page++)
            {
                var batch = await garmin.SearchActivitiesAsync(token, page * PageSize, PageSize, since, ct);
                fetched += batch.Count;
                seen.UnionWith(batch.Select(a => a.Id));
                var (a, u) = await activities.UpsertAsync(userId, batch, at, ct);
                (added, updated) = (added + a, updated + u);
                if (batch.Count < PageSize)
                {
                    complete = true;
                    break;
                }
            }
            if (full && complete && seen.Count > 0)
            {
                removed = await activities.DeleteMissingAsync(userId, seen, ct);
            }
            var days = await daily.SyncAsync(userId, token, at, ct);
            var tracksAdded = await SyncTracksAsync(userId, token, maxTracks, at, ct);
            await keys.RecordSyncAsync(userId, at, null, keyRejected: false, ct);
            logger.LogInformation(
                "Garmin {Kind} sync for user {UserId}: {Fetched} activities received, {Added} new, {Updated} changed, {Removed} deleted, {Tracks} tracks stored, {Days} days of metrics",
                full ? "full" : "incremental", userId, fetched, added, updated, removed, tracksAdded, days);
            return new GarminSyncResult(fetched, added, updated, removed, tracksAdded, days, at, full);
        }
        catch (AccountDeletedException)
        {
            logger.LogInformation("Garmin sync for user {UserId} stopped: the account was deleted", userId);
            return null;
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
        foreach (var (activityId, lapsOnly) in await tracks.PendingAsync(userId, max, ct))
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
                await MarkAsync(userId, activityId, lapsOnly, GarminTrackStore.None, ct);
                continue;
            }
            FitRecording recording;
            try
            {
                recording = FitDecoder.ReadZip(zip);
            }
            catch (FitFormatException exception)
            {
                logger.LogWarning("Garmin activity {ActivityId} of user {UserId}: track unreadable: {Reason}", activityId, userId, exception.Message);
                await MarkAsync(userId, activityId, lapsOnly, GarminTrackStore.Unreadable, ct);
                continue;
            }
            if (lapsOnly)
            {
                await tracks.SaveLapsAsync(userId, activityId, recording, ct);
                continue;
            }
            if (await tracks.SaveAsync(userId, activityId, recording, at, ct))
            {
                stored++;
                // A failure is logged and left to the hourly task, never stopping the sync
                await segments.ExamineActivityAsync(userId, activityId, ct);
            }
        }
        await segments.ForgetTracklessAsync(userId, ct);
        return stored;
    }

    /// <summary>No file, or an unreadable one. What an earlier download stored stays when only the laps were missing.</summary>
    private Task MarkAsync(string userId, long activityId, bool lapsOnly, string status, CancellationToken ct) =>
        lapsOnly ? tracks.MarkLapsReadAsync(userId, activityId, ct) : tracks.MarkAsync(userId, activityId, status, ct);
}
