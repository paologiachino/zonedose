using Zonedose.Garmin.Activities;

namespace Zonedose.Garmin.Segments;

/// <summary>What counts as a pass in one sport.</summary>
/// <param name="Sport">One of <see cref="SegmentSports.All"/>.</param>
/// <param name="ToleranceMeters">How far from the segment's line a pass may be.</param>
/// <param name="StoppedBelowMps">Slower than this is standing still, for the time moving.</param>
public sealed record SegmentRules(string Sport, double ToleranceMeters, double StoppedBelowMps);

/// <summary>
/// The sports that have segments, and every threshold in one place: starting
/// values, to be tuned on real activities. A change that alters which passes are
/// found must raise <see cref="RulesVersion"/>: every activity is then examined
/// again by the hourly task.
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

    public const int RulesVersion = 1;

    /// <summary>Cycling that is not comparable with a ride on the road: helped by a motor, or not outdoors.</summary>
    private static readonly string[] NotARide = ["e_bike", "ebike", "virtual", "indoor"];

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
        Cycling => new SegmentRules(Cycling, 25, 0.5),
        CrossCountrySkiing => new SegmentRules(CrossCountrySkiing, 25, 0.5),
        // Under trees and between rocks GPS is worse, and a steep climb is walked at 2 km/h
        Hiking => new SegmentRules(Hiking, 40, 0.3),
        _ => throw new ArgumentOutOfRangeException(nameof(sport), sport, "Not a segment sport"),
    };
}
