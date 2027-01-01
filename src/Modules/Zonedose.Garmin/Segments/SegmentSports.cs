using Zonedose.Garmin.Activities;

namespace Zonedose.Garmin.Segments;

/// <summary>The least a climb must be to be proposed; the gain is from its bottom to its top.</summary>
public sealed record ClimbRules(double MinLengthMeters, double MinGrade, double MinGainMeters);

/// <summary>What a flat stretch must be to be proposed: <c>MaxGrade</c> is up or down, in percent.</summary>
public sealed record FlatRules(double MinLengthMeters, double MaxLengthMeters, double MaxGrade);

/// <summary>What counts as a pass, and what is worth proposing, in one sport.</summary>
/// <param name="Sport">One of <see cref="SegmentSports.All"/>.</param>
/// <param name="ToleranceMeters">How far from the segment's line a pass may be.</param>
/// <param name="PlannedToleranceMeters">
/// The same for the line of a planned route: a planner draws a road with few points and cuts
/// its bends, on top of the error of the recording the segment was cut from. A starting
/// value, to be tuned on real routes.
/// </param>
/// <param name="StoppedBelowMps">Slower than this is standing still, for the time moving.</param>
/// <param name="Climb">Climbs worth proposing.</param>
/// <param name="Flat">Flat stretches worth proposing.</param>
public sealed record SegmentRules(string Sport, double ToleranceMeters, double PlannedToleranceMeters, double StoppedBelowMps, ClimbRules Climb, FlatRules Flat);

/// <summary>
/// The sports that have segments, and every threshold in one place: starting
/// values, to be tuned on real activities. A change that alters which passes are
/// found must raise <see cref="RulesVersion"/>: every activity is then examined
/// again by the hourly task. One that alters what is proposed must raise
/// <see cref="ProposalRulesVersion"/>: the proposals nobody answered are then
/// replaced.
/// </summary>
public static class SegmentSports
{
    public const string Cycling = "cycling";
    public const string CrossCountrySkiing = "cross_country_skiing";
    public const string Hiking = "hiking";

    public static readonly string[] All = [Cycling, CrossCountrySkiing, Hiking];

    /// <summary>The shortest segment a person can create.</summary>
    public const double MinLengthMeters = 300;

    /// <summary>How much the distance of a pass may differ from the segment's length.</summary>
    public const double LengthTolerance = 0.05;

    /// <summary>
    /// The same for a planned route: a drawn line and a recording of the same road
    /// differ in length more than two recordings do, above all on hairpins. A
    /// starting value, to be tuned on real routes.
    /// </summary>
    public const double PlannedLengthTolerance = 0.10;

    /// <summary>2: cyclocross and enduro count as cycling.</summary>
    public const int RulesVersion = 2;

    public const int ProposalRulesVersion = 1;

    /// <summary>How many different activities must have covered a climb, this one included, before it is proposed.</summary>
    public const int ClimbActivities = 2;

    /// <summary>The same for a flat stretch: only repetition makes one worth a segment.</summary>
    public const int FlatActivities = 3;

    /// <summary>Cycling that is not comparable with a ride on the road: helped by a motor, or not outdoors.</summary>
    private static readonly string[] NotARide = ["e_bike", "ebike", "e_enduro", "virtual", "indoor"];

    /// <summary>The segment sport of a Garmin activity type; null when the type has no segments.</summary>
    public static string? Of(string? typeKey)
    {
        bool Has(string word) => typeKey!.Contains(word, StringComparison.OrdinalIgnoreCase);
        return GarminSports.Of(typeKey) switch
        {
            GarminSports.Cycling when !NotARide.Any(Has) => Cycling,
            GarminSports.Winter when Has("cross_country") || Has("skate_ski") => CrossCountrySkiing,
            GarminSports.Walking when Has("hiking") => Hiking,
            _ => null,
        };
    }

    public static SegmentRules Rules(string sport) => sport switch
    {
        Cycling => new SegmentRules(Cycling, 25, 35, 0.5, new ClimbRules(500, 3, 30), new FlatRules(2_000, 10_000, 1)),
        CrossCountrySkiing => new SegmentRules(CrossCountrySkiing, 25, 35, 0.5, new ClimbRules(300, 3, 20), new FlatRules(1_000, 5_000, 1.5)),
        // Under trees and between rocks GPS is worse, and a steep climb is walked at 2 km/h
        Hiking => new SegmentRules(Hiking, 40, 40, 0.3, new ClimbRules(500, 8, 100), new FlatRules(1_000, 5_000, 2)),
        _ => throw new ArgumentOutOfRangeException(nameof(sport), sport, "Not a segment sport"),
    };
}
