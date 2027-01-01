using System.Buffers.Binary;
using System.IO.Compression;

namespace Zonedose.Garmin.Tracks;

/// <summary>One GPS point of an activity: where, when, and what the watch measured there.</summary>
/// <remarks>
/// Cadence is as the FIT file records it: revolutions per minute on a bike, and
/// for running strides per minute of one foot (Garmin Connect doubles it to show
/// steps per minute), fractional part included.
/// </remarks>
public sealed record TrackPoint(DateTimeOffset Time, double Latitude, double Longitude, double? AltitudeMeters, int? HeartRate)
{
    /// <summary>Distance covered from the start, as the watch measured it.</summary>
    public double? DistanceMeters { get; init; }

    public double? SpeedMetersPerSecond { get; init; }

    public int? PowerWatts { get; init; }

    public double? CadenceRpm { get; init; }
}

/// <summary>What the watch measured at one moment, wherever it was.</summary>
public sealed record MeasurePoint(DateTimeOffset Time, int? HeartRate, double? DistanceMeters, double? SpeedMetersPerSecond, int? PowerWatts, double? CadenceRpm)
{
    /// <summary>Whether a chart would have something to draw here (a distance alone is not a chart).</summary>
    public bool HasValues => HeartRate is not null || SpeedMetersPerSecond is not null || PowerWatts is not null || CadenceRpm is not null;
}

/// <summary>The figures the watch gave a lap. Cadence as in <see cref="TrackPoint"/>.</summary>
public abstract record LapFigures
{
    /// <summary>How long it lasted without the pauses.</summary>
    public double? TimerSeconds { get; init; }

    public double? DistanceMeters { get; init; }

    public int? AverageHeartRate { get; init; }

    public int? MaxHeartRate { get; init; }

    public int? AveragePowerWatts { get; init; }

    public int? MaxPowerWatts { get; init; }

    public double? AverageCadenceRpm { get; init; }

    public int? AscentMeters { get; init; }

    public int? DescentMeters { get; init; }

    /// <summary>"active", "rest", "warmup", "cooldown", "recovery" or "interval"; null if the file does not say.</summary>
    public string? Intensity { get; init; }
}

/// <summary>One lap of the file; <paramref name="ElapsedSeconds"/> counts the pauses too.</summary>
public sealed record FitLap(DateTimeOffset Start, double ElapsedSeconds) : LapFigures;

/// <summary>
/// What an activity file holds: the points with a position, which make the
/// track, and the measures of every record, with a position or not. An indoor
/// activity has only the second.
/// </summary>
public sealed record FitRecording(IReadOnlyList<TrackPoint> Points, IReadOnlyList<MeasurePoint> Measures)
{
    public IReadOnlyList<FitLap> Laps { get; init; } = [];
}

/// <summary>The file is not a FIT file Zonedose can read.</summary>
public sealed class FitFormatException(string message) : Exception(message);

/// <summary>
/// A minimal reader of Garmin's FIT activity files: it keeps only the "record"
/// messages (position and measures) and the "lap" ones, and steps over everything else.
///
/// Written from the public description of the FIT protocol rather than with
/// Garmin's FIT SDK, whose licence is not compatible with the AGPL. What it
/// handles:
/// <list type="bullet">
/// <item>the file header (12 or 14 bytes) and the data size it announces;</item>
/// <item>definition messages, little or big endian, with developer fields
/// (skipped by size);</item>
/// <item>data messages and compressed-timestamp headers;</item>
/// <item>record fields: timestamp (253), position_lat (0), position_long (1),
/// altitude (2), enhanced_altitude (78), heart_rate (3), cadence (4),
/// fractional_cadence (53), distance (5), speed (6), enhanced_speed (73),
/// power (7);</item>
/// <item>lap fields: start_time (2), total_elapsed_time (7), total_timer_time (8),
/// total_distance (9), avg_heart_rate (15), max_heart_rate (16), avg_cadence (17),
/// avg_fractional_cadence (80), avg_power (19), max_power (20), total_ascent (21),
/// total_descent (22), intensity (23).</item>
/// </list>
/// The CRCs are not checked: a damaged file shows up as an unreadable
/// structure or as no records. Only the first FIT file of a chained file is read.
/// </summary>
public static class FitDecoder
{
    /// <summary>Unzipped size above which a file is refused (a long ultra is a few MB).</summary>
    public const long MaxFitBytes = 64L * 1024 * 1024;

    private const ushort RecordMessage = 20;
    private const ushort LapMessage = 19;
    private const byte TimestampField = 253;

    /// <summary>FIT times count seconds from 1989-12-31T00:00:00Z.</summary>
    private static readonly DateTimeOffset Epoch = new(1989, 12, 31, 0, 0, 0, TimeSpan.Zero);

    private const double SemicirclesToDegrees = 180.0 / 2147483648.0;

    /// <summary>The recording of the FIT file inside Garmin's download (a zip with the original file).</summary>
    public static FitRecording ReadZip(byte[] zip)
    {
        ZipArchive archive;
        try
        {
            archive = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        }
        catch (InvalidDataException)
        {
            throw new FitFormatException("The download is not a zip file");
        }
        using (archive)
        {
            var entry = archive.Entries.FirstOrDefault(e => e.FullName.EndsWith(".fit", StringComparison.OrdinalIgnoreCase))
                ?? throw new FitFormatException("The download has no FIT file (the activity may come from a GPX or TCX upload)");
            if (entry.Length > MaxFitBytes)
            {
                throw new FitFormatException("The FIT file is too large");
            }
            using var stream = entry.Open();
            var bytes = new byte[entry.Length];
            try
            {
                stream.ReadExactly(bytes);
            }
            catch (Exception exception) when (exception is InvalidDataException or EndOfStreamException)
            {
                throw new FitFormatException("The zip file is damaged");
            }
            return Read(bytes);
        }
    }

    public static FitRecording Read(ReadOnlySpan<byte> file)
    {
        if (file.Length < 12)
        {
            throw new FitFormatException("Too short for a FIT file");
        }
        int headerSize = file[0];
        if (headerSize is not (12 or 14) || file.Length < headerSize || !file.Slice(8, 4).SequenceEqual(".FIT"u8))
        {
            throw new FitFormatException("Not a FIT file");
        }
        var dataSize = BinaryPrimitives.ReadUInt32LittleEndian(file[4..]);
        if (dataSize > file.Length - headerSize)
        {
            throw new FitFormatException("The FIT file is truncated");
        }
        var data = file.Slice(headerSize, (int)dataSize);

        var definitions = new Definition?[16];
        var points = new List<TrackPoint>();
        var measures = new List<MeasurePoint>();
        var laps = new List<FitLap>();
        uint lastTimestamp = 0;
        var pos = 0;
        while (pos < data.Length)
        {
            var header = data[pos++];
            if ((header & 0x80) != 0)
            {
                // Compressed timestamp header: local type in bits 5-6, 5-bit time offset
                var definition = definitions[(header >> 5) & 0x03] ?? throw new FitFormatException("Data before its definition");
                var offset = (uint)(header & 0x1F);
                var timestamp = (lastTimestamp & ~0x1Fu) + offset;
                if (offset < (lastTimestamp & 0x1F))
                {
                    timestamp += 0x20;
                }
                lastTimestamp = timestamp;
                pos = ReadData(data, pos, definition, timestamp, points, measures, laps, ref lastTimestamp);
            }
            else if ((header & 0x40) != 0)
            {
                pos = ReadDefinition(data, pos, hasDeveloperFields: (header & 0x20) != 0, out var definition);
                definitions[header & 0x0F] = definition;
            }
            else
            {
                var definition = definitions[header & 0x0F] ?? throw new FitFormatException("Data before its definition");
                pos = ReadData(data, pos, definition, null, points, measures, laps, ref lastTimestamp);
            }
        }
        return new FitRecording(points, measures) { Laps = laps };
    }

    private sealed record Field(byte Number, byte Size);

    private sealed record Definition(bool BigEndian, ushort Global, Field[] Fields, int DeveloperBytes);

    private static int ReadDefinition(ReadOnlySpan<byte> data, int pos, bool hasDeveloperFields, out Definition definition)
    {
        Need(data, pos, 5);
        var bigEndian = data[pos + 1] == 1;
        var global = bigEndian
            ? BinaryPrimitives.ReadUInt16BigEndian(data[(pos + 2)..])
            : BinaryPrimitives.ReadUInt16LittleEndian(data[(pos + 2)..]);
        int count = data[pos + 4];
        pos += 5;
        Need(data, pos, count * 3);
        var fields = new Field[count];
        for (var i = 0; i < count; i++, pos += 3)
        {
            fields[i] = new Field(data[pos], data[pos + 1]);
        }
        var developerBytes = 0;
        if (hasDeveloperFields)
        {
            Need(data, pos, 1);
            int devCount = data[pos++];
            Need(data, pos, devCount * 3);
            for (var i = 0; i < devCount; i++, pos += 3)
            {
                developerBytes += data[pos + 1];
            }
        }
        definition = new Definition(bigEndian, global, fields, developerBytes);
        return pos;
    }

    private static int ReadData(ReadOnlySpan<byte> data, int pos, Definition definition, uint? headerTimestamp,
        List<TrackPoint> points, List<MeasurePoint> measures, List<FitLap> laps, ref uint lastTimestamp)
    {
        if (definition.Global == LapMessage && ReadLap(data, pos, definition) is { } lap)
        {
            laps.Add(lap);
        }
        uint? timestamp = headerTimestamp;
        int? lat = null, lon = null, heartRate = null, power = null, cadence = null;
        double? altitude = null, enhancedAltitude = null, distance = null, speed = null, enhancedSpeed = null, fractionalCadence = null;
        foreach (var field in definition.Fields)
        {
            Need(data, pos, field.Size);
            var value = data.Slice(pos, field.Size);
            pos += field.Size;
            switch (field.Number, field.Size)
            {
                case (TimestampField, 4):
                    if (U32(value, definition) is { } t)
                    {
                        timestamp = t;
                        lastTimestamp = t;
                    }
                    break;
                case (0, 4) when definition.Global == RecordMessage:
                    lat = S32(value, definition);
                    break;
                case (1, 4) when definition.Global == RecordMessage:
                    lon = S32(value, definition);
                    break;
                case (2, 2) when definition.Global == RecordMessage:
                    altitude = U16(value, definition) / 5.0 - 500;
                    break;
                case (78, 4) when definition.Global == RecordMessage:
                    enhancedAltitude = U32(value, definition) is { } e ? e / 5.0 - 500 : null;
                    break;
                case (3, 1) when definition.Global == RecordMessage:
                    heartRate = U8(value);
                    break;
                case (4, 1) when definition.Global == RecordMessage:
                    cadence = U8(value);
                    break;
                case (53, 1) when definition.Global == RecordMessage:
                    fractionalCadence = U8(value) / 128.0;
                    break;
                case (5, 4) when definition.Global == RecordMessage:
                    distance = U32(value, definition) / 100.0;
                    break;
                case (6, 2) when definition.Global == RecordMessage:
                    speed = U16(value, definition) / 1000.0;
                    break;
                case (73, 4) when definition.Global == RecordMessage:
                    enhancedSpeed = U32(value, definition) / 1000.0;
                    break;
                case (7, 2) when definition.Global == RecordMessage:
                    power = U16(value, definition);
                    break;
            }
        }
        Need(data, pos, definition.DeveloperBytes);
        pos += definition.DeveloperBytes;

        if (definition.Global != RecordMessage || timestamp is not { } ts)
        {
            return pos;
        }
        var time = Epoch.AddSeconds(ts);
        var cadenceRpm = cadence + (fractionalCadence ?? 0);
        measures.Add(new MeasurePoint(time, heartRate, distance, enhancedSpeed ?? speed, power, cadenceRpm));
        // A record without a position (indoor, or before the GPS fix) is not a track point
        if (lat is { } la && lon is { } lo)
        {
            points.Add(new TrackPoint(time, la * SemicirclesToDegrees, lo * SemicirclesToDegrees,
                enhancedAltitude ?? altitude, heartRate)
            {
                DistanceMeters = distance,
                SpeedMetersPerSecond = enhancedSpeed ?? speed,
                PowerWatts = power,
                CadenceRpm = cadenceRpm,
            });
        }
        return pos;
    }

    /// <summary>The lap that starts at <paramref name="pos"/>; null without a start or a duration, since it could not be placed.</summary>
    private static FitLap? ReadLap(ReadOnlySpan<byte> data, int pos, Definition definition)
    {
        uint? start = null;
        double? elapsed = null, timer = null, distance = null, fractionalCadence = null;
        int? heartRate = null, maxHeartRate = null, cadence = null, power = null, maxPower = null, ascent = null, descent = null;
        string? intensity = null;
        foreach (var field in definition.Fields)
        {
            Need(data, pos, field.Size);
            var value = data.Slice(pos, field.Size);
            pos += field.Size;
            switch (field.Number, field.Size)
            {
                case (2, 4):
                    start = U32(value, definition);
                    break;
                case (7, 4):
                    elapsed = U32(value, definition) / 1000.0;
                    break;
                case (8, 4):
                    timer = U32(value, definition) / 1000.0;
                    break;
                case (9, 4):
                    distance = U32(value, definition) / 100.0;
                    break;
                case (15, 1):
                    heartRate = U8(value);
                    break;
                case (16, 1):
                    maxHeartRate = U8(value);
                    break;
                case (17, 1):
                    cadence = U8(value);
                    break;
                case (80, 1):
                    fractionalCadence = U8(value) / 128.0;
                    break;
                case (19, 2):
                    power = U16(value, definition);
                    break;
                case (20, 2):
                    maxPower = U16(value, definition);
                    break;
                case (21, 2):
                    ascent = U16(value, definition);
                    break;
                case (22, 2):
                    descent = U16(value, definition);
                    break;
                case (23, 1):
                    intensity = value[0] switch
                    {
                        0 => "active",
                        1 => "rest",
                        2 => "warmup",
                        3 => "cooldown",
                        4 => "recovery",
                        5 => "interval",
                        _ => null,
                    };
                    break;
            }
        }
        return start is { } s && elapsed is { } e
            ? new FitLap(Epoch.AddSeconds(s), e)
            {
                TimerSeconds = timer,
                DistanceMeters = distance,
                AverageHeartRate = heartRate,
                MaxHeartRate = maxHeartRate,
                AveragePowerWatts = power,
                MaxPowerWatts = maxPower,
                AverageCadenceRpm = cadence + (fractionalCadence ?? 0),
                AscentMeters = ascent,
                DescentMeters = descent,
                Intensity = intensity,
            }
            : null;
    }

    private static int? U8(ReadOnlySpan<byte> value) => value[0] == byte.MaxValue ? null : value[0];

    private static int? U16(ReadOnlySpan<byte> value, Definition definition)
    {
        var v = definition.BigEndian ? BinaryPrimitives.ReadUInt16BigEndian(value) : BinaryPrimitives.ReadUInt16LittleEndian(value);
        return v == ushort.MaxValue ? null : v;
    }

    private static uint? U32(ReadOnlySpan<byte> value, Definition definition)
    {
        var v = definition.BigEndian ? BinaryPrimitives.ReadUInt32BigEndian(value) : BinaryPrimitives.ReadUInt32LittleEndian(value);
        return v == uint.MaxValue ? null : v;
    }

    private static int? S32(ReadOnlySpan<byte> value, Definition definition)
    {
        var v = definition.BigEndian ? BinaryPrimitives.ReadInt32BigEndian(value) : BinaryPrimitives.ReadInt32LittleEndian(value);
        return v == int.MaxValue ? null : v;
    }

    private static void Need(ReadOnlySpan<byte> data, int pos, int count)
    {
        if (count > data.Length - pos)
        {
            throw new FitFormatException("The FIT file ends in the middle of a message");
        }
    }
}
