using System.Globalization;
using Zonedose.Garmin.Segments;
using Zonedose.Routes;

namespace Zonedose.Web.Tests;

/// <summary>What is read from a GPX file, and which files are refused. Synthetic files only.</summary>
public sealed class GpxReaderTests
{
    private const string Point1 = """<trkpt lat="45.5" lon="7.25"><ele>600</ele><time>2026-01-01T08:00:00Z</time></trkpt>""";
    private const string Point2 = """<trkpt lat="45.51" lon="7.25"><ele>650</ele></trkpt>""";
    private const string Point3 = """<trkpt lat="45.52" lon="7.25"><ele>700</ele></trkpt>""";

    private static string Gpx(string content, string version = "1/1") =>
        $"""<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/{version}">{content}</gpx>""";

    private static string Track(string points) => Gpx($"<trk><trkseg>{points}</trkseg></trk>");

    [Fact]
    public void The_points_of_every_part_of_the_track_are_joined()
    {
        var gpx = GpxReader.Read(Gpx(
            $"<metadata><name>File</name></metadata><trk><name>Synthetic tour</name><trkseg>{Point1}</trkseg><trkseg>{Point2}</trkseg></trk>"
            + $"<trk><name>Second</name><trkseg>{Point3}</trkseg></trk>"));

        Assert.Equal("Synthetic tour", gpx.Name);
        Assert.Equal([45.5, 45.51, 45.52], gpx.Line.Latitudes);
        Assert.Equal([7.25, 7.25, 7.25], gpx.Line.Longitudes);
        Assert.Equal([600, 650, 700], gpx.Line.AltitudesMeters);
        Assert.Equal(0, gpx.Line.DistancesMeters[0]);
        Assert.Equal(2224, gpx.Line.LengthMeters, 1.0);
    }

    [Fact]
    public void Without_a_name_on_the_track_the_name_of_the_file_is_used()
    {
        Assert.Equal("File", GpxReader.Read(Gpx($"<metadata><name> File\n</name></metadata><trk><trkseg>{Point1}{Point2}</trkseg></trk>")).Name);
        Assert.Null(GpxReader.Read(Track(Point1 + Point2)).Name);
    }

    [Fact]
    public void Without_a_track_the_route_is_read()
    {
        var gpx = GpxReader.Read(Gpx("""<rte><name>Planned</name><rtept lat="45.5" lon="7.25"/><rtept lat="45.51" lon="7.25"/></rte>"""));

        Assert.Equal("Planned", gpx.Name);
        Assert.Equal(2, gpx.Line.Latitudes.Length);
    }

    [Theory]
    [InlineData("1/0")]
    [InlineData("1/1")]
    public void Both_versions_of_gpx_are_read(string version) =>
        Assert.Equal(2, GpxReader.Read(Gpx($"<trk><trkseg>{Point1}{Point2}</trkseg></trk>", version)).Line.Latitudes.Length);

    [Fact]
    public void Altitudes_can_be_missing_everywhere_or_at_some_points()
    {
        const string flat = """<trkpt lat="45.53" lon="7.25"/>""";
        const string odd = """<trkpt lat="45.54" lon="7.25"><ele>NaN</ele></trkpt>""";

        Assert.Equal([null, null], GpxReader.Read(Track(flat + odd)).Line.AltitudesMeters);
        var some = GpxReader.Read(Track(Point1 + flat + Point3)).Line;
        Assert.Equal([600, null, 700], some.AltitudesMeters);
        Assert.Equal(100, SegmentGeometry.Climb(some.AltitudesMeters)!.Value.Gain, 0.1);
    }

    [Fact]
    public void Numbers_are_read_the_same_in_every_language()
    {
        var before = CultureInfo.CurrentCulture;
        CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("it-IT");
        try
        {
            Assert.Equal(45.5, GpxReader.Read(Track(Point1 + Point2)).Line.Latitudes[0]);
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    [Theory]
    [InlineData("")]
    [InlineData("not XML")]
    [InlineData("<gpx><trk>")]
    [InlineData("""<kml><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="2" lon="1"/></trkseg></trk></kml>""")]
    [InlineData("<gpx/>")]
    [InlineData("""<gpx><trk><trkseg><trkpt lat="1" lon="1"/></trkseg></trk></gpx>""")]
    [InlineData("""<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="1"/></trkseg></trk></gpx>""")]
    [InlineData("""<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="91" lon="1"/></trkseg></trk></gpx>""")]
    [InlineData("""<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="181"/></trkseg></trk></gpx>""")]
    [InlineData("""<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="NaN"/></trkseg></trk></gpx>""")]
    [InlineData("""<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lon="2"/></trkseg></trk></gpx>""")]
    [InlineData("""<!DOCTYPE gpx [<!ENTITY a "b">]><gpx><trk><name>&a;</name><trkseg><trkpt lat="1" lon="1"/><trkpt lat="2" lon="1"/></trkseg></trk></gpx>""")]
    public void A_file_that_is_not_a_usable_gpx_is_refused(string text) =>
        Assert.Throws<InvalidGpxException>(() => GpxReader.Read(text));

    [Fact]
    public void Elements_nested_too_deep_are_refused()
    {
        // Building a document takes the square of its depth: minutes, for a file within the limit
        static string Nested(int depth) => Gpx($"<trk><trkseg>{Point1}{Point2}</trkseg></trk><extensions>"
            + string.Concat(Enumerable.Repeat("<a>", depth)) + string.Concat(Enumerable.Repeat("</a>", depth)) + "</extensions>");

        Assert.Equal(2, GpxReader.Read(Nested(10)).Line.Latitudes.Length);
        Assert.Throws<InvalidGpxException>(() => GpxReader.Read(Nested(100)));
        Assert.Throws<InvalidGpxException>(() => GpxReader.Read(string.Concat(Enumerable.Repeat("<a>", 20_000))));
    }

    [Theory]
    [InlineData("1e308")]
    [InlineData("-1e308")]
    [InlineData("10001")]
    [InlineData("-1001")]
    public void An_altitude_found_nowhere_on_earth_is_missing(string altitude) =>
        Assert.Equal([600, null], GpxReader.Read(Track(Point1 + $"""<trkpt lat="45.51" lon="7.25"><ele>{altitude}</ele></trkpt>""")).Line.AltitudesMeters);

    [Fact]
    public void Too_many_points_are_refused()
    {
        static string Points(int count) => string.Concat(Enumerable.Range(0, count)
            .Select(i => string.Create(CultureInfo.InvariantCulture, $"<trkpt lat=\"{45 + i * 0.00001:F5}\" lon=\"7\"/>")));

        Assert.Equal(GpxReader.MaxPoints, GpxReader.Read(Track(Points(GpxReader.MaxPoints))).Line.Latitudes.Length);
        Assert.Throws<InvalidGpxException>(() => GpxReader.Read(Track(Points(GpxReader.MaxPoints + 1))));
    }
}
