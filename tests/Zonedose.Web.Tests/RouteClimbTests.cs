using Zonedose.Garmin.Segments;
using Zonedose.Routes;

namespace Zonedose.Web.Tests;

/// <summary>Gain and loss of a planned line do not depend on how far apart its points are.</summary>
public sealed class RouteClimbTests
{
    private static (double Gain, double Loss)? Climb(params (double At, double? Altitude)[] points) =>
        RouteClimb.Of(new SegmentLine(new double[points.Length], new double[points.Length],
            [.. points.Select(p => p.Altitude)], [.. points.Select(p => p.At)]));

    [Fact]
    public void Summits_between_points_far_apart_count_in_full()
    {
        var (gain, loss) = Climb((0, 600), (1000, 650), (2000, 630), (3000, 700))!.Value;

        // The method ignores changes under 2 m, so it loses a little at each summit and dip
        Assert.Equal(120, gain, 6.0);
        Assert.Equal(20, loss, 4.0);
    }

    [Fact]
    public void More_points_on_the_same_line_change_nothing()
    {
        var few = Climb((0, 600), (1000, 700), (2000, 600))!.Value;
        var many = Climb([.. Enumerable.Range(0, 201).Select(i => (i * 10.0, (double?)(700 - Math.Abs(i - 100))))])!.Value;

        Assert.Equal(few.Gain, many.Gain, 0.5);
        Assert.Equal(few.Loss, many.Loss, 0.5);
    }

    [Fact]
    public void Points_without_altitude_are_passed_over()
    {
        Assert.Equal(100, Climb((0, null), (500, 600), (1000, null), (1500, 700))!.Value.Gain, 1.0);
        Assert.Null(Climb((0, 600), (1000, null)));
        Assert.Null(Climb((0, null), (1000, null)));
    }

    [Fact]
    public void A_line_across_the_world_is_worked_out_too() =>
        Assert.Equal(100, Climb((0, 0), (500_000_000, 100))!.Value.Gain, 3.0);

    [Fact]
    public void Points_in_the_same_place_do_not_break_it() =>
        Assert.Equal(50, Climb((0, 600), (0, 600), (1000, 650), (1000, 650))!.Value.Gain, 1.0);
}
