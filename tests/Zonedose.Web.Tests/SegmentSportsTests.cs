using Zonedose.Garmin.Segments;

namespace Zonedose.Web.Tests;

/// <summary>Which Garmin types can have segments, and under which sport.</summary>
public sealed class SegmentSportsTests
{
    [Theory]
    [InlineData("road_biking", "cycling")]
    [InlineData("gravel_cycling", "cycling")]
    [InlineData("mountain_biking", "cycling")]
    [InlineData("cross_country_skiing_ws", "cross_country_skiing")]
    [InlineData("skate_skiing_ws", "cross_country_skiing")]
    [InlineData("hiking", "hiking")]
    [InlineData("cyclocross", "cycling")]
    [InlineData("enduro_mtb", "cycling")]
    [InlineData("e_enduro_mtb", null)]
    [InlineData("e_bike_fitness", null)]
    [InlineData("e_bike_mountain", null)]
    [InlineData("virtual_ride", null)]
    [InlineData("indoor_cycling", null)]
    [InlineData("walking", null)]
    [InlineData("running", null)]
    [InlineData("cross_country_running", null)]
    [InlineData("resort_skiing_snowboarding_ws", null)]
    [InlineData(null, null)]
    public void A_type_belongs_to_a_segment_sport_or_to_none(string? typeKey, string? sport) =>
        Assert.Equal(sport, SegmentSports.Of(typeKey));

    [Theory]
    [InlineData("cycling", 25, 35)]
    [InlineData("cross_country_skiing", 25, 35)]
    [InlineData("hiking", 40, 40)]
    public void Each_sport_has_its_distances_from_the_line(string sport, double recorded, double planned) =>
        Assert.Equal((recorded, planned), (SegmentSports.Rules(sport).ToleranceMeters, SegmentSports.Rules(sport).PlannedToleranceMeters));
}
