using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>
/// Compares activities with segments and stores the passes found. A new segment
/// (or one with a new line) is compared with the past activities, a new track with
/// the existing segments.
///
/// Neither can miss the other when they arrive together: a segment is stored
/// before its activities are read, and a track before the segments are, so
/// whichever comes second sees the other.
///
/// An activity that fails is logged (its id and the kind of error, never a
/// position) and left for the hourly task.
/// </summary>
public sealed class SegmentExaminer(
    GarminSegmentStore segments, GarminActivityStore activities, GarminTrackStore tracks, ILogger<SegmentExaminer> logger)
{
    /// <summary>Past activities compared while the person who creates a segment waits; the hourly task does the rest.</summary>
    public const int MaxActivitiesAtCreation = 200;

    /// <summary>
    /// Compares a segment with the past activities that went there, newest first,
    /// at most <paramref name="maxActivities"/> (null: all). The segment becomes
    /// complete when none was left out.
    /// </summary>
    public async Task ExamineSegmentAsync(string userId, SegmentShape segment, int? maxActivities, CancellationToken ct)
    {
        var rules = SegmentSports.Rules(segment.Sport);
        var types = await TypesAsync(userId, segment.Sport, ct);
        var candidates = await segments.CandidatesAsync(userId, segment, types, rules.ToleranceMeters, ct);
        var complete = maxActivities is null || candidates.Count <= maxActivities;
        foreach (var activityId in candidates.Take(maxActivities ?? int.MaxValue))
        {
            complete &= await TryAsync(userId, activityId, async () =>
            {
                if (await tracks.GetAsync(userId, activityId, ct) is { } track)
                {
                    await segments.SavePassesAsync(userId, activityId, track.StoredAt,
                        [new FoundPasses(segment, SegmentMatcher.Passes(track, segment.Line, rules))], ct);
                }
            });
        }
        if (complete)
        {
            await segments.SetCompleteAsync(userId, segment, ct);
        }
    }

    /// <summary>The Garmin types of a sport among the user's activities.</summary>
    public async Task<string[]> TypesAsync(string userId, string sport, CancellationToken ct) =>
        [.. (await activities.TypeCountsAsync(userId, ct)).Where(t => SegmentSports.Of(t.TypeKey) == sport).Select(t => t.TypeKey!)];

    /// <summary>
    /// Compares an activity with the user's segments of its sport and records that
    /// it was done; false if it failed, and then it stays to be examined.
    /// </summary>
    public Task<bool> ExamineActivityAsync(string userId, long activityId, CancellationToken ct) =>
        TryAsync(userId, activityId, async () =>
        {
            if (await activities.GetAsync(userId, activityId, ct) is not var (activity, _))
            {
                return;
            }
            var sport = SegmentSports.Of(activity.TypeKey);
            var shapes = sport is null ? [] : await segments.ShapesAsync(userId, sport, ct);
            // Most activities have nothing to be compared with: their points are not even read
            var track = shapes.Count > 0 ? await tracks.GetAsync(userId, activityId, ct) : null;
            if ((track?.StoredAt ?? await tracks.StoredAtAsync(userId, activityId, ct)) is not { } storedAt)
            {
                return;
            }
            FoundPasses[] found = [.. shapes.Select(s => new FoundPasses(s, SegmentMatcher.Passes(track!, s.Line, SegmentSports.Rules(s.Sport))))];
            await segments.SaveExaminedAsync(userId, activityId, activity.TypeKey ?? "", sport, storedAt, found, ct);
        });

    /// <summary>Removes the passes of activities that no longer have a track; a failure is logged and left to the hourly task.</summary>
    public async Task ForgetTracklessAsync(string userId, CancellationToken ct)
    {
        try
        {
            await segments.DropTracklessAsync(userId, ct);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError("Passes of user {UserId} without a track could not be removed: {Error}", userId, exception.GetType().Name);
        }
    }

    /// <summary>
    /// What the sync and the creation of segments left behind: every segment not
    /// complete, then up to <paramref name="maxActivities"/> activities never
    /// examined or examined with an older track, sport or version of the rules.
    /// Returns how many activities it examined.
    /// </summary>
    public async Task<int> CatchUpAsync(string userId, int maxActivities, CancellationToken ct)
    {
        await ForgetTracklessAsync(userId, ct);
        foreach (var segment in await segments.IncompleteAsync(userId, ct))
        {
            await ExamineSegmentAsync(userId, segment, maxActivities: null, ct);
        }
        var examined = 0;
        foreach (var activityId in await segments.PendingAsync(userId, maxActivities, ct))
        {
            examined += await ExamineActivityAsync(userId, activityId, ct) ? 1 : 0;
        }
        return examined;
    }

    private async Task<bool> TryAsync(string userId, long activityId, Func<Task> work)
    {
        try
        {
            await work();
            return true;
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            // The kind of error only: a database message could quote the values it was given
            logger.LogError("Garmin activity {ActivityId} of user {UserId} could not be compared with the segments: {Error}",
                activityId, userId, exception.GetType().Name);
            return false;
        }
    }
}
