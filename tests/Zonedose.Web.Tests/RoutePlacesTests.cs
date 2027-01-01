using Zonedose.Garmin.Segments;
using Zonedose.Routes.Weather;

namespace Zonedose.Web.Tests;

/// <summary>Which places of a route the weather is asked for.</summary>
public sealed class RoutePlacesTests
{
    /// <summary>One degree of latitude is about 111 km: 0.0045 is 500 m.</summary>
    private static IReadOnlyList<RoutePlace> Places(params (double At, double Latitude, double? Altitude)[] points) =>
        RoutePlaces.Of(new SegmentLine([.. points.Select(_ => 7.25)], [.. points.Select(p => p.Latitude)],
            [.. points.Select(p => p.Altitude)], [.. points.Select(p => p.At)]));

    private static string[] Roles(IReadOnlyList<RoutePlace> places) => [.. places.Select(p => string.Join('+', p.Roles))];

    [Fact]
    public void A_ride_has_start_highest_and_finish()
    {
        var places = Places((0, 45.5, 600), (20_000, 45.6, 2400), (40_000, 45.7, 1200));

        Assert.Equal(["start", "highest", "finish"], Roles(places));
        Assert.Equal([0, 20_000, 40_000], places.Select(p => p.FromStartMeters));
        Assert.Equal([600, 2400, 1200], places.Select(p => p.ElevationMeters));
        Assert.Equal((45.6, 7.25), (places[1].Latitude, places[1].Longitude));
    }

    [Fact]
    public void A_loop_has_start_and_finish_together()
    {
        var places = Places((0, 45.5, 600), (20_000, 45.6, 2400), (40_000, 45.5, 600));

        Assert.Equal(["start+finish", "highest"], Roles(places));
        Assert.Equal(0, places[0].FromStartMeters);
    }

    [Fact]
    public void A_climb_ends_at_the_highest_point() =>
        Assert.Equal(["start", "highest+finish"], Roles(Places((0, 45.5, 600), (20_000, 45.6, 2400))));

    [Fact]
    public void A_descent_starts_at_the_highest_point() =>
        Assert.Equal(["start+highest", "finish"], Roles(Places((0, 45.5, 2400), (20_000, 45.6, 600))));

    [Theory]
    [InlineData(700, "start+finish")]
    [InlineData(701, "start|finish")]
    public void Close_but_much_higher_is_another_place(double finish, string expected)
    {
        var places = Places((0, 45.5, 600), (20_000, 45.6, 2400), (40_000, 45.5045, finish));

        Assert.Equal(expected, string.Join('|', Roles(places).Where(r => r != "highest")));
    }

    [Fact]
    public void More_than_a_kilometre_away_is_another_place() =>
        Assert.Equal(["start", "highest", "finish"], Roles(Places((0, 45.5, 600), (20_000, 45.6, 2400), (40_000, 45.5095, 600))));

    [Fact]
    public void Without_altitudes_there_is_no_highest_point()
    {
        var places = Places((0, 45.5, null), (20_000, 45.6, null), (40_000, 45.7, null));

        Assert.Equal(["start", "finish"], Roles(places));
        Assert.All(places, p => Assert.Null(p.ElevationMeters));
    }

    [Fact]
    public void A_start_without_altitude_does_not_hide_the_highest_point()
    {
        var places = Places((0, 45.5, null), (20_000, 45.6, 900), (40_000, 45.7, 700));

        Assert.Equal(["start", "highest", "finish"], Roles(places));
        Assert.Equal([null, 900, 700], places.Select(p => p.ElevationMeters));
    }

    [Fact]
    public void The_first_of_two_equal_tops_is_taken() =>
        Assert.Equal(10_000, Places((0, 45.5, 600), (10_000, 45.6, 2400), (20_000, 45.7, 2400), (40_000, 45.8, 600))[1].FromStartMeters);

    [Theory]
    [InlineData(9500)]
    [InlineData(1e308)]
    [InlineData(double.NaN)]
    public void An_impossible_elevation_is_missing(double altitude)
    {
        var places = Places((0, 45.5, altitude), (20_000, 45.6, 2400), (40_000, 45.7, -600));

        Assert.Equal(["start", "highest", "finish"], Roles(places));
        Assert.Equal([null, 2400, null], places.Select(p => p.ElevationMeters));
    }

    /// <summary>Without it, the service would let any station speak for the place, also one far below.</summary>
    [Theory]
    [InlineData(null, 2400.0, 45.7, 600.0, "start+highest:2400|finish:600")]
    [InlineData(null, 2400.0, 45.5, 600.0, "start+highest:2400|finish:600")]
    [InlineData(600.0, 695.0, 45.5, 590.0, "start+highest+finish:695")]
    public void A_shared_place_keeps_the_height_of_its_top(double? start, double? top, double finishLatitude, double? finish, string expected)
    {
        // The top is 55 m from the start
        var places = Places((0, 45.5, start), (55, 45.5005, top), (40_000, finishLatitude, finish));

        Assert.Equal(expected, string.Join('|', places.Select(p => FormattableString.Invariant($"{string.Join('+', p.Roles)}:{p.ElevationMeters}"))));
        Assert.Equal((45.5, 0), (places[0].Latitude, places[0].FromStartMeters));
    }

    [Fact]
    public void A_shared_place_takes_the_height_that_is_known()
    {
        var places = Places((0, 45.5, null), (20_000, 45.6, 2400), (40_000, 45.5, 600));

        Assert.Equal(["start+finish", "highest"], Roles(places));
        Assert.Equal(600, places[0].ElevationMeters);
    }
}
