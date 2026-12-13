using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>
/// Compares activities with segments and stores the passes found. A new segment
/// is compared with the past activities, a new track with the existing segments.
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
        string[] types = [.. (await activities.TypeCountsAsync(userId, ct))
            .Where(t => SegmentSports.Of(t.TypeKey) == segment.Sport)
            .Select(t => t.TypeKey!)];
        var candidates = await segments.CandidatesAsync(userId, segment, types, rules.ToleranceMeters, ct);
        var complete = maxActivities is null || candidates.Count <= maxActivities;
        foreach (var activityId in candidates.Take(maxActivities ?? int.MaxValue))
        {
            complete &= await TryAsync(userId, activityId, async () =>
            {
                if (await tracks.GetAsync(userId, activityId, ct) is { } track)
                {
                    await segments.SavePassesAsync(userId, activityId, track.StoredAt,
                        new Dictionary<long, IReadOnlyList<SegmentPass>> { [segment.Id] = SegmentMatcher.Passes(track, segment.Line, rules) }, ct);
                }
            });
        }
        if (complete)
        {
            await segments.SetCompleteAsync(userId, segment.Id, ct);
        }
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
