using System.Buffers.Binary;
using System.IO.Compression;

namespace Zonedose.Web.Tests;

/// <summary>A synthetic GPS point, for the fake Garmin and the FIT tests.</summary>
public sealed record FakePoint(DateTimeOffset Time, double Latitude, double Longitude, double? Altitude = null, int? HeartRate = null);

/// <summary>
/// Writes small synthetic FIT files, byte by byte as the protocol describes
/// them, to feed the decoder: never a real recording.
/// </summary>
public sealed class FitWriter
{
    private static readonly DateTimeOffset Epoch = new(1989, 12, 31, 0, 0, 0, TimeSpan.Zero);
    private const double SemicirclesPerDegree = 2147483648.0 / 180.0;

    private readonly List<byte> _data = [];
    private readonly Dictionary<byte, (bool BigEndian, bool Timestamp, byte DeveloperBytes)> _records = [];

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
    /// compressed timestamp headers), lat, long, enhanced_altitude, heart_rate.
    /// </summary>
    public FitWriter DefineRecord(byte local, bool bigEndian = false, bool timestamp = true, byte developerBytes = 0)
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
        _data.Add((byte)fields.Count);
        fields.ForEach(_data.AddRange);
        if (developerBytes > 0)
        {
            _data.AddRange([1, 0, developerBytes, 0]); // one developer field: number 0, its size, data index 0
        }
        _records[local] = (bigEndian, timestamp, developerBytes);
        return this;
    }

    /// <summary>A record message with a normal header; a null position leaves it invalid (no fix).</summary>
    public FitWriter Record(byte local, DateTimeOffset time, double? latitude, double? longitude, double? altitude = null, int? heartRate = null)
    {
        _data.Add(local);
        WriteRecord(local, (uint)(time - Epoch).TotalSeconds, latitude, longitude, altitude, heartRate);
        return this;
    }

    /// <summary>A record message with a compressed timestamp header (5-bit offset).</summary>
    public FitWriter CompressedRecord(byte local, int offset, double latitude, double longitude)
    {
        _data.Add((byte)(0x80 | (local << 5) | (offset & 0x1F)));
        WriteRecord(local, null, latitude, longitude, null, null);
        return this;
    }

    public FitWriter Point(byte local, FakePoint p) => Record(local, p.Time, p.Latitude, p.Longitude, p.Altitude, p.HeartRate);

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

    /// <summary>A whole activity file: file_id, then one record per point.</summary>
    public static byte[] Activity(IEnumerable<FakePoint> points)
    {
        var writer = new FitWriter().FileId(0).DefineRecord(1);
        foreach (var p in points)
        {
            writer.Point(1, p);
        }
        return writer.Build();
    }

    private void WriteRecord(byte local, uint? timestamp, double? latitude, double? longitude, double? altitude, int? heartRate)
    {
        var (bigEndian, hasTimestamp, developerBytes) = _records[local];
        if (hasTimestamp)
        {
            Add32(timestamp!.Value, bigEndian);
        }
        Add32(latitude is { } la ? (uint)(int)Math.Round(la * SemicirclesPerDegree) : 0x7FFFFFFF, bigEndian);
        Add32(longitude is { } lo ? (uint)(int)Math.Round(lo * SemicirclesPerDegree) : 0x7FFFFFFF, bigEndian);
        Add32(altitude is { } al ? (uint)Math.Round((al + 500) * 5) : uint.MaxValue, bigEndian);
        _data.Add(heartRate is { } hr ? (byte)hr : byte.MaxValue);
        for (var i = 0; i < developerBytes; i++)
        {
            _data.Add(0xAB);
        }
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
