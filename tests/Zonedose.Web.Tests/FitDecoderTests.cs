using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>The FIT reader, on synthetic files. No database needed.</summary>
public sealed class FitDecoderTests
{
    private static readonly DateTimeOffset Start = new(2026, 11, 1, 6, 30, 0, TimeSpan.Zero);

    [Fact]
    public void Reads_the_points_and_skips_other_messages()
    {
        var file = new FitWriter().FileId(0).DefineRecord(1)
            .Record(1, Start, 45.0703, 7.6869, 239.4, 142)
            .Record(1, Start.AddSeconds(5), 45.0710, 7.6875, null, null)
            .Build();

        var points = FitDecoder.Read(file).Points;

        Assert.Equal(2, points.Count);
        Assert.Equal(Start, points[0].Time);
        Assert.Equal(45.0703, points[0].Latitude, 6);
        Assert.Equal(7.6869, points[0].Longitude, 6);
        Assert.Equal(239.4, points[0].AltitudeMeters!.Value, 1);
        Assert.Equal(142, points[0].HeartRate);
        Assert.Null(points[1].AltitudeMeters);
        Assert.Null(points[1].HeartRate);
    }

    [Fact]
    public void Reads_distance_speed_power_and_cadence()
    {
        var file = new FitWriter().DefineRecord(1).DefineRecord(2, bigEndian: true, legacySpeed: true)
            .Point(1, new FakePoint(Start, 45.07, 7.68, Distance: 1234.56, Speed: 3.456, Power: 287, Cadence: 86.5))
            .Point(2, new FakePoint(Start.AddSeconds(1), 45.07, 7.68, Distance: 1237.5, Speed: 2.9, Power: 301, Cadence: 90))
            .Point(1, new FakePoint(Start.AddSeconds(2), 45.07, 7.68))
            .Build();

        var points = FitDecoder.Read(file).Points;

        Assert.Equal(1234.56, points[0].DistanceMeters!.Value, 2);
        Assert.Equal(3.456, points[0].SpeedMetersPerSecond!.Value, 3);
        Assert.Equal(287, points[0].PowerWatts);
        Assert.Equal(86.5, points[0].CadenceRpm);
        // Big endian, and the older 16-bit speed field instead of enhanced_speed
        Assert.Equal(1237.5, points[1].DistanceMeters!.Value, 2);
        Assert.Equal(2.9, points[1].SpeedMetersPerSecond!.Value, 3);
        Assert.Equal(301, points[1].PowerWatts);
        Assert.Equal(90, points[1].CadenceRpm);
        // Invalid values: the watch measured none of them
        Assert.Null(points[2].DistanceMeters);
        Assert.Null(points[2].SpeedMetersPerSecond);
        Assert.Null(points[2].PowerWatts);
        Assert.Null(points[2].CadenceRpm);
    }

    [Fact]
    public void Records_without_a_position_are_not_points()
    {
        var file = new FitWriter().DefineRecord(0)
            .Record(0, Start, null, null, heartRate: 90)
            .Record(0, Start.AddSeconds(1), 45.07, 7.68)
            .Build();

        var recording = FitDecoder.Read(file);
        Assert.Single(recording.Points);
        // Their measures count all the same
        Assert.Equal([90, null], recording.Measures.Select(m => m.HeartRate));
        Assert.Equal([true, false], recording.Measures.Select(m => m.HasValues));
    }

    [Fact]
    public void Reads_big_endian_definitions_and_skips_developer_fields()
    {
        var file = new FitWriter()
            .DefineRecord(2, bigEndian: true, developerBytes: 3)
            .Record(2, Start, -33.8688, 151.2093, 58, 120)
            .Build();

        var point = Assert.Single(FitDecoder.Read(file).Points);
        Assert.Equal(-33.8688, point.Latitude, 6);
        Assert.Equal(151.2093, point.Longitude, 6);
        Assert.Equal(120, point.HeartRate);
    }

    [Fact]
    public void Compressed_timestamp_headers_count_from_the_last_timestamp_and_roll_over()
    {
        // Full timestamp ends in 0x1E; offsets 0x1F, then 0x02 (rolled past 0x20)
        var start = new DateTimeOffset(1989, 12, 31, 0, 0, 0, TimeSpan.Zero).AddSeconds(0x40000000 + 0x1E);
        var file = new FitWriter().DefineRecord(0).DefineRecord(1, timestamp: false)
            .Record(0, start, 45.0, 7.0)
            .CompressedRecord(1, 0x1F, 45.1, 7.1)
            .CompressedRecord(1, 0x02, 45.2, 7.2)
            .Build();

        var points = FitDecoder.Read(file).Points;

        Assert.Equal([start, start.AddSeconds(1), start.AddSeconds(4)], points.Select(p => p.Time));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Reads_the_laps(bool bigEndian)
    {
        var file = new FitWriter().DefineRecord(1).Point(1, new FakePoint(Start, 45.07, 7.68))
            .Lap(2, new FakeLap(Start, 600.5, 590.25, 3210.75, 112, 128, 120, 180, 82.5, 14, 3, Intensity: 2), bigEndian)
            .Lap(2, new FakeLap(Start.AddSeconds(601), 300), bigEndian)
            .Build();

        var recording = FitDecoder.Read(file);

        Assert.Single(recording.Points);
        Assert.Equal(
            [
                new FitLap(Start, 600.5)
                {
                    TimerSeconds = 590.25, DistanceMeters = 3210.75, AverageHeartRate = 112, MaxHeartRate = 128, AveragePowerWatts = 120,
                    MaxPowerWatts = 180, AverageCadenceRpm = 82.5, AscentMeters = 14, DescentMeters = 3, Intensity = "warmup",
                },
                // The watch measured nothing else
                new FitLap(Start.AddSeconds(601), 300),
            ],
            recording.Laps);
    }

    [Theory]
    [InlineData(0, "active")]
    [InlineData(1, "rest")]
    [InlineData(3, "cooldown")]
    [InlineData(4, "recovery")]
    [InlineData(5, "interval")]
    [InlineData(77, null)]
    public void Names_the_intensity_of_a_lap(byte number, string? name)
    {
        var file = new FitWriter().Lap(0, new FakeLap(Start, 60, Intensity: number)).Build();

        Assert.Equal(name, Assert.Single(FitDecoder.Read(file).Laps).Intensity);
    }

    [Fact]
    public void Reads_the_fit_file_inside_garmins_zip()
    {
        var zip = FitWriter.Zip(FitWriter.Activity([new FakePoint(Start, 45, 7), new FakePoint(Start.AddSeconds(3), 45.001, 7.001)]));

        Assert.Equal(2, FitDecoder.ReadZip(zip).Points.Count);
    }

    [Fact]
    public void Refuses_what_is_not_a_readable_fit_file()
    {
        Assert.Throws<FitFormatException>(() => FitDecoder.Read("not a fit file at all"u8.ToArray()));
        Assert.Throws<FitFormatException>(() => FitDecoder.ReadZip([1, 2, 3, 4]));
        Assert.Throws<FitFormatException>(() => FitDecoder.ReadZip(FitWriter.Zip("<gpx/>"u8.ToArray(), "track.gpx")));

        // Data size larger than the file, and a message cut in half
        var whole = new FitWriter().DefineRecord(0).Record(0, Start, 45, 7).Build();
        Assert.Throws<FitFormatException>(() => FitDecoder.Read(whole.AsSpan(0, whole.Length - 8)));
        var cut = whole.ToArray();
        cut[4] -= 3;
        Assert.Throws<FitFormatException>(() => FitDecoder.Read(cut));

        // A data message whose definition never came
        var orphan = new FitWriter().Build().Concat(new byte[] { 0x05 }).ToArray();
        orphan[4] = 1;
        orphan[14] = 0x05;
        Assert.Throws<FitFormatException>(() => FitDecoder.Read(orphan.AsSpan(0, 15)));
    }
}
