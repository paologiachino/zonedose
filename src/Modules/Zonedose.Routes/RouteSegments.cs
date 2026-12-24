using Zonedose.Garmin.Segments;

namespace Zonedose.Routes;

/// <summary>
/// The person's segments a planned route covers from end to end, in their direction.
/// Worked out at each request and never stored: a segment created, changed or
/// deleted after the import needs no update of the routes.
/// </summary>
public sealed class RouteSegments(GarminSegmentStore segments)
{
    /// <summary>
    /// In the order met along the line; a segment covered twice is there twice. Only
    /// confirmed segments of the route's sport, whatever its type: a proposal is not a segment yet.
    /// </summary>
    public async Task<IReadOnlyList<(StoredSegment Segment, CoveredStretch Stretch)>> FindAsync(
        string userId, string sport, string? type, SegmentLine line, CancellationToken ct)
    {
        if (!RouteSports.HasSegments(sport, type))
        {
            return [];
        }
        var confirmed = (await segments.ListAsync(userId, sport, ct)).ToDictionary(s => s.Id);
        if (confirmed.Count == 0)
        {
            return [];
        }
        var tolerance = SegmentSports.Rules(sport).PlannedToleranceMeters;
        return [.. (await segments.ShapesAsync(userId, sport, ct))
            .Where(shape => confirmed.ContainsKey(shape.Id))
            .SelectMany(shape => SegmentMatcher.Covered(line, shape.Line, tolerance, SegmentSports.PlannedLengthTolerance)
                .Select(stretch => (Segment: confirmed[shape.Id], Stretch: stretch)))
            .OrderBy(found => found.Stretch.FromMeters)
            .ThenBy(found => found.Stretch.ToMeters)
            .ThenBy(found => found.Segment.Id)];
    }
}
