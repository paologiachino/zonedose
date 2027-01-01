using System.Buffers.Binary;
using System.IO.Compression;

namespace Zonedose.Web.Tests;

/// <summary>A synthetic GPS point, for the fake Garmin and the FIT tests.</summary>
public sealed record FakePoint(DateTimeOffset Time, double Latitude, double Longitude, double? Altitude = null, int? HeartRate = null,
    double? Distance = null, double? Speed = null, int? Power = null, double? Cadence = null);

/// <summary>A synthetic lap; <paramref name="Intensity"/> is FIT's number (2 is a warm-up).</summary>
public sealed record FakeLap(DateTimeOffset Start, double Elapsed, double? Timer = null, double? Distance = null, int? HeartRate = null,
    int? MaxHeartRate = null, int? Power = null, int? MaxPower = null, double? Cadence = null, int? Ascent = null, int? Descent = null, byte? Intensity = null);

/// <summary>
/// Writes small synthetic FIT files, byte by byte as the protocol describes
/// them, to feed the decoder: never a real recording.
/// </summary>
public sealed class FitWriter
{
    private static readonly DateTimeOffset Epoch = new(1989, 12, 31, 0, 0, 0, TimeSpan.Zero);
    private const double SemicirclesPerDegree = 2147483648.0 / 180.0;

    private readonly List<byte> _data = [];
    private readonly Dictionary<byte, (bool BigEndian, bool Timestamp, byte DeveloperBytes, bool LegacySpeed)> _records = [];

    /// <summary>A file_id message (global 0), which the decoder must step over.</summary>
    public FitWriter FileId(byte local)
    {
        _data.Add((byte)(0x40 | local));
        _data.AddRange([0, 0, 0, 0, 2]); // reserved, little endian, global 0, 2 fields
        _data.AddRange([0, 1, 0x00]);    // type: enum, 1 byte
        _data.AddRange([4, 4, 0x86]);    // time_created: uint32
        _data.Add(local);
        _data.Add(4);                    // type = activity
        Add32(0x3B9ACA00, bigEndian: false);
        return this;
    }

    /// <summary>
    /// A record definition (global 20): timestamp (unless the messages will use
    /// compressed timestamp headers), lat, long, enhanced_altitude, heart_rate,
    /// distance, enhanced_speed (or the older 16-bit speed), power, cadence and
    /// fractional_cadence.
    /// </summary>
    public FitWriter DefineRecord(byte local, bool bigEndian = false, bool timestamp = true, byte developerBytes = 0, bool legacySpeed = false)
    {
        _data.Add((byte)(0x40 | (developerBytes > 0 ? 0x20 : 0) | local));
        _data.Add(0);
        _data.Add(bigEndian ? (byte)1 : (byte)0);
        if (bigEndian)
        {
            _data.AddRange([0, 20]);
        }
        else
        {
            _data.AddRange([20, 0]);
        }
        var fields = new List<byte[]>();
        if (timestamp)
        {
            fields.Add([253, 4, 0x86]);
        }
        fields.Add([0, 4, 0x85]);
        fields.Add([1, 4, 0x85]);
        fields.Add([78, 4, 0x86]);
        fields.Add([3, 1, 0x02]);
        fields.Add([5, 4, 0x86]);
        fields.Add(legacySpeed ? [6, 2, 0x84] : [73, 4, 0x86]);
        fields.Add([7, 2, 0x84]);
        fields.Add([4, 1, 0x02]);
        fields.Add([53, 1, 0x02]);
        _data.Add((byte)fields.Count);
        fields.ForEach(_data.AddRange);
        if (developerBytes > 0)
        {
            _data.AddRange([1, 0, developerBytes, 0]); // one developer field: number 0, its size, data index 0
        }
        _records[local] = (bigEndian, timestamp, developerBytes, legacySpeed);
        return this;
    }

    /// <summary>A record message with a normal header; a null position leaves it invalid (no fix).</summary>
    public FitWriter Record(byte local, DateTimeOffset time, double? latitude, double? longitude, double? altitude = null, int? heartRate = null)
        => Point(local, new FakePoint(time, latitude ?? double.NaN, longitude ?? double.NaN, altitude, heartRate));

    /// <summary>A record message with a compressed timestamp header (5-bit offset).</summary>
    public FitWriter CompressedRecord(byte local, int offset, double latitude, double longitude)
    {
        _data.Add((byte)(0x80 | (local << 5) | (offset & 0x1F)));
        WriteRecord(local, null, new FakePoint(default, latitude, longitude));
        return this;
    }

    /// <summary>A record message with a normal header; a NaN position leaves it invalid (no fix).</summary>
    public FitWriter Point(byte local, FakePoint p)
    {
        _data.Add(local);
        WriteRecord(local, (uint)(p.Time - Epoch).TotalSeconds, p);
        return this;
    }

    /// <summary>The definition and the message of a lap (global 19); an unknown figure is written as invalid.</summary>
    public FitWriter Lap(byte local, FakeLap lap, bool bigEndian = false)
    {
        _data.Add((byte)(0x40 | local));
        _data.AddRange([0, bigEndian ? (byte)1 : (byte)0]);
        Add16(19, bigEndian);
        byte[][] fields =
        [
            [253, 4, 0x86], [2, 4, 0x86], [7, 4, 0x86], [8, 4, 0x86], [9, 4, 0x86], [15, 1, 0x02], [16, 1, 0x02], [17, 1, 0x02], [80, 1, 0x02],
            [19, 2, 0x84], [20, 2, 0x84], [21, 2, 0x84], [22, 2, 0x84], [23, 1, 0x00],
        ];
        _data.Add((byte)fields.Length);
        Array.ForEach(fields, _data.AddRange);
        _data.Add(local);
        var start = (uint)(lap.Start - Epoch).TotalSeconds;
        Add32(start + (uint)lap.Elapsed, bigEndian);
        Add32(start, bigEndian);
        Add32((uint)Math.Round(lap.Elapsed * 1000), bigEndian);
        Add32(lap.Timer is { } t ? (uint)Math.Round(t * 1000) : uint.MaxValue, bigEndian);
        Add32(lap.Distance is { } d ? (uint)Math.Round(d * 100) : uint.MaxValue, bigEndian);
        _data.Add((byte)(lap.HeartRate ?? byte.MaxValue));
        _data.Add((byte)(lap.MaxHeartRate ?? byte.MaxValue));
        _data.Add(lap.Cadence is { } c ? (byte)Math.Floor(c) : byte.MaxValue);
        _data.Add(lap.Cadence is { } f ? (byte)Math.Round((f - Math.Floor(f)) * 128) : byte.MaxValue);
        foreach (var number in new[] { lap.Power, lap.MaxPower, lap.Ascent, lap.Descent })
        {
            Add16((ushort)(number ?? ushort.MaxValue), bigEndian);
        }
        _data.Add(lap.Intensity ?? byte.MaxValue);
        return this;
    }

    /// <summary>The file: 14-byte header, the messages, a CRC (zero: the decoder does not check it).</summary>
    public byte[] Build()
    {
        var file = new byte[14 + _data.Count + 2];
        file[0] = 14;
        file[1] = 0x20;
        BinaryPrimitives.WriteUInt16LittleEndian(file.AsSpan(2), 2195);
        BinaryPrimitives.WriteUInt32LittleEndian(file.AsSpan(4), (uint)_data.Count);
        ".FIT"u8.CopyTo(file.AsSpan(8));
        _data.CopyTo(file, 14);
        return file;
    }

    /// <summary>Wrapped as Garmin's download wraps it: a zip with the FIT file.</summary>
    public static byte[] Zip(byte[] content, string name = "12345678901_ACTIVITY.fit")
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            using var entry = zip.CreateEntry(name).Open();
            entry.Write(content);
        }
        return buffer.ToArray();
    }

    /// <summary>A whole activity file: file_id, then one record per point, then the laps.</summary>
    public static byte[] Activity(IEnumerable<FakePoint> points, IEnumerable<FakeLap>? laps = null)
    {
        var writer = new FitWriter().FileId(0).DefineRecord(1);
        foreach (var p in points)
        {
            writer.Point(1, p);
        }
        foreach (var lap in laps ?? [])
        {
            writer.Lap(2, lap);
        }
        return writer.Build();
    }

    private void WriteRecord(byte local, uint? timestamp, FakePoint p)
    {
        var (bigEndian, hasTimestamp, developerBytes, legacySpeed) = _records[local];
        if (hasTimestamp)
        {
            Add32(timestamp!.Value, bigEndian);
        }
        Add32(double.IsNaN(p.Latitude) ? 0x7FFFFFFF : (uint)(int)Math.Round(p.Latitude * SemicirclesPerDegree), bigEndian);
        Add32(double.IsNaN(p.Longitude) ? 0x7FFFFFFF : (uint)(int)Math.Round(p.Longitude * SemicirclesPerDegree), bigEndian);
        Add32(p.Altitude is { } al ? (uint)Math.Round((al + 500) * 5) : uint.MaxValue, bigEndian);
        _data.Add(p.HeartRate is { } hr ? (byte)hr : byte.MaxValue);
        Add32(p.Distance is { } d ? (uint)Math.Round(d * 100) : uint.MaxValue, bigEndian);
        if (legacySpeed)
        {
            Add16(p.Speed is { } v ? (ushort)Math.Round(v * 1000) : ushort.MaxValue, bigEndian);
        }
        else
        {
            Add32(p.Speed is { } v ? (uint)Math.Round(v * 1000) : uint.MaxValue, bigEndian);
        }
        Add16(p.Power is { } w ? (ushort)w : ushort.MaxValue, bigEndian);
        _data.Add(p.Cadence is { } c ? (byte)Math.Floor(c) : byte.MaxValue);
        _data.Add(p.Cadence is { } f ? (byte)Math.Round((f - Math.Floor(f)) * 128) : byte.MaxValue);
        for (var i = 0; i < developerBytes; i++)
        {
            _data.Add(0xAB);
        }
    }

    private void Add16(ushort value, bool bigEndian)
    {
        var bytes = new byte[2];
        if (bigEndian)
        {
            BinaryPrimitives.WriteUInt16BigEndian(bytes, value);
        }
        else
        {
            BinaryPrimitives.WriteUInt16LittleEndian(bytes, value);
        }
        _data.AddRange(bytes);
    }

    private void Add32(uint value, bool bigEndian)
    {
        var bytes = new byte[4];
        if (bigEndian)
        {
            BinaryPrimitives.WriteUInt32BigEndian(bytes, value);
        }
        else
        {
            BinaryPrimitives.WriteUInt32LittleEndian(bytes, value);
        }
        _data.AddRange(bytes);
    }
}
