using System.Globalization;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;
using Zonedose.Routes;

namespace Zonedose.Web.Tests;

/// <summary>The GPX of a route: what the reader reads back is what was written.</summary>
public sealed class GpxWriterTests
{
    private static SegmentLine Line(params double?[] altitudes)
    {
        double[] longitudes = [.. altitudes.Select((_, i) => 7.25 + i / 1000.0)];
        double[] latitudes = [.. altitudes.Select((_, i) => 45.5123456 + i / 1000.0)];
        return new SegmentLine(longitudes, latitudes, altitudes, TrackDistance.Along(latitudes, longitudes));
    }

    [Theory]
    [InlineData("Synthetic tour")]
    [InlineData("Up <b>& down</b> \"there\" ]]> 🚴")]
    public void What_is_written_is_read_back(string name)
    {
        var line = Line(600.25, null, -3);

        var read = GpxReader.Read(GpxWriter.Write(name, line));

        Assert.Equal(name, read.Name);
        Assert.Equal(line.Longitudes, read.Line.Longitudes);
        Assert.Equal(line.Latitudes, read.Line.Latitudes);
        Assert.Equal(line.AltitudesMeters, read.Line.AltitudesMeters);
    }

    [Fact]
    public void A_missing_altitude_and_the_times_are_not_there()
    {
        var gpx = GpxWriter.Write("Synthetic tour", Line(600, null));

        Assert.Single(System.Text.RegularExpressions.Regex.Matches(gpx, "<ele>"));
        Assert.DoesNotContain("<time", gpx, StringComparison.Ordinal);
        Assert.Contains("version=\"1.1\"", gpx, StringComparison.Ordinal);
        Assert.Contains("encoding=\"utf-8\"", gpx, StringComparison.Ordinal);
    }

    [Fact]
    public void Numbers_have_a_dot_and_no_exponent_in_every_language()
    {
        var before = CultureInfo.CurrentCulture;
        CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("it-IT");
        try
        {
            var gpx = GpxWriter.Write("Equator", new SegmentLine([0.00000001, 7.25], [0, 45.5], [0.5, null], [0, 1]));

            Assert.Contains("lat=\"45.5\" lon=\"7.25\"", gpx, StringComparison.Ordinal);
            Assert.Contains("lon=\"0.00000001\"", gpx, StringComparison.Ordinal);
            Assert.Contains("<ele>0.5</ele>", gpx, StringComparison.Ordinal);
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    [Fact]
    public void A_character_xml_cannot_have_is_left_out() =>
        Assert.Equal("a b", GpxReader.Read(GpxWriter.Write("a\uFFFE b", Line(1, 2))).Name);

    [Theory]
    [InlineData("Synthetic tour", "Synthetic tour.gpx")]
    [InlineData("Up/down\\..\"<x>|a:b?*", "Up-down-..--x--a-b--.gpx")]
    [InlineData("../..", "-...gpx")]
    [InlineData("...", "percorso.gpx")]
    public void The_file_name_is_one_every_system_takes(string name, string expected) => Assert.Equal(expected, GpxWriter.FileName(name));
}
