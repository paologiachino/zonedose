using Microsoft.Extensions.Logging;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Segments;

/// <summary>
/// Looks at activities for stretches worth a segment, and stores them as
/// proposals with their passes. The finders say what could be one; the matcher
/// then counts the activities that really covered it, so a proposal never
/// promises more passes than the segment will have.
///
/// Called by the hourly task only: a person never waits for it.
/// </summary>
public sealed class SegmentProposer(
    GarminSegmentStore segments, GarminTrackStore tracks, SegmentExaminer examiner, TimeProvider clock, ILogger<SegmentProposer> logger)
{
    /// <summary>The latest activities of a sport among which a flat stretch must be repeated.</summary>
    private const int MaxRoutes = 500;

    /// <summary>
    /// Looks at up to <paramref name="maxActivities"/> activities not looked at yet
    /// with the current thresholds, newest first; returns how many it did. One
    /// that fails is logged and left for the next run.
    /// </summary>
    public async Task<int> LookAsync(string userId, int maxActivities, CancellationToken ct)
    {
        await segments.DeleteOutdatedProposalsAsync(userId, ct);
        var looked = 0;
        foreach (var sport in SegmentSports.All)
        {
            var types = await examiner.TypesAsync(userId, sport, ct);
            var unseen = types.Length > 0 ? await segments.UnseenAsync(userId, types, maxActivities - looked, ct) : [];
            if (unseen.Count == 0)
            {
                continue;
            }
            var rules = SegmentSports.Rules(sport);
            var routes = new RouteIndex(rules.ToleranceMeters);
            var indexed = new HashSet<long>();
            foreach (var (id, longitudes, latitudes) in await segments.RoutesAsync(userId, types, MaxRoutes, ct))
            {
                routes.Add(id, longitudes, latitudes);
                indexed.Add(id);
            }
            var known = (await segments.KnownAsync(userId, sport, ct)).Select(k => k.Shape.Line).ToList();
            foreach (var activityId in unseen)
            {
                try
                {
                    if (await tracks.GetAsync(userId, activityId, ct) is not { } track)
                    {
                        continue;
                    }
                    if (indexed.Add(activityId))
                    {
                        routes.Add(activityId, track.Longitudes, track.Latitudes);
                    }
                    await ProposeAsync(userId, track, types, rules, routes, known, ct);
                    await segments.SetSeenAsync(userId, activityId, track.StoredAt, ct);
                    looked++;
                }
                catch (Exception exception) when (exception is not OperationCanceledException)
                {
                    logger.LogError("Garmin activity {ActivityId} of user {UserId} could not be searched for proposals: {Error}",
                        activityId, userId, exception.GetType().Name);
                }
            }
        }
        return looked;
    }

    /// <summary>Takes back the proposals that are nearly the same as a segment just made by hand.</summary>
    public async Task WithdrawAsync(string userId, string sport, SegmentLine line, CancellationToken ct)
    {
        var tolerance = SegmentSports.Rules(sport).ToleranceMeters;
        long[] same = [.. (await segments.KnownAsync(userId, sport, ct))
            .Where(k => k.Status == GarminSegmentStore.Proposed && SegmentOverlap.NearlySame(k.Shape.Line, line, tolerance))
            .Select(k => k.Shape.Id)];
        if (same.Length > 0)
        {
            await segments.DeleteProposalsAsync(userId, same, ct);
        }
    }

    private async Task ProposeAsync(
        string userId, StoredTrack track, string[] types, SegmentRules rules, RouteIndex routes, List<SegmentLine> known, CancellationToken ct)
    {
        if (TrackProfile.Of(track) is not { } profile)
        {
            return;
        }
        var climbs = ClimbFinder.Find(profile, rules.Climb);
        var flats = FlatFinder.Find(profile, climbs, routes, rules.Flat, SegmentSports.FlatActivities);
        foreach (var (stretch, kind, least) in climbs.Select(c => (c, "climb", SegmentSports.ClimbActivities))
            .Concat(flats.Select(f => (f, "flat", SegmentSports.FlatActivities))))
        {
            var line = profile.Cut(track, stretch);
            if (known.Any(k => SegmentOverlap.NearlySame(k, line, rules.ToleranceMeters))
                || !await CoveredAsync(userId, new SegmentShape(0, rules.Sport, line), types, rules, least, ct))
            {
                continue;
            }
            var climb = SegmentGeometry.Climb(line.AltitudesMeters);
            var id = await segments.AddAsync(userId, new NewSegment(
                // No name: the frontend suggests one from the figures, in the reader's language
                rules.Sport, kind, "", GarminSegmentStore.Proposed, line, climb?.Gain, climb?.Loss, SegmentGeometry.AverageGrade(line)),
                clock.GetUtcNow(), ct);
            known.Add(line);
            await examiner.ExamineSegmentAsync(userId, new SegmentShape(id, rules.Sport, line), maxActivities: null, ct);
        }
    }

    /// <summary>Whether at least so many activities have a pass on the stretch; laps of one count once.</summary>
    private async Task<bool> CoveredAsync(
        string userId, SegmentShape shape, string[] types, SegmentRules rules, int least, CancellationToken ct)
    {
        var candidates = await segments.CandidatesAsync(userId, shape, types, rules.ToleranceMeters, ct);
        var covered = 0;
        for (var i = 0; i < candidates.Count && covered < least && covered + candidates.Count - i >= least; i++)
        {
            if (await tracks.GetAsync(userId, candidates[i], ct) is { } track && SegmentMatcher.Passes(track, shape.Line, rules).Count > 0)
            {
                covered++;
            }
        }
        return covered >= least;
    }
}
