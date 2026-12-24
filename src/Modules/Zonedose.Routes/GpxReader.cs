using System.Globalization;
using System.Xml;
using System.Xml.Linq;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Routes;

/// <summary>What is kept of a GPX file: its name, if it has one, and the line.</summary>
public sealed record ImportedGpx(string? Name, SegmentLine Line);

/// <summary>The file is not a GPX that can be used. The message says why and never quotes the file.</summary>
public sealed class InvalidGpxException(string message) : Exception(message);

/// <summary>
/// Reads the GPX file a planner exports. The points are those of the track, all
/// its parts joined, or of the route when there is no track. Times and everything
/// else are ignored.
///
/// The file is untrusted: DTDs, and so entities, are refused, and nothing outside
/// it is ever fetched.
/// </summary>
public static class GpxReader
{
    public const int MaxBytes = 5 * 1024 * 1024;

    public const int MaxPoints = 50_000;

    /// <summary>Far more than a GPX needs, extensions included.</summary>
    private const int MaxDepth = 32;

    /// <summary>Beyond the lowest and the highest places on earth: an altitude outside is an error of the file.</summary>
    private const double MinAltitude = -1_000, MaxAltitude = 10_000;

    private static readonly XmlReaderSettings Settings = new() { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null };

    /// <exception cref="InvalidGpxException">The text is not a GPX that can be used.</exception>
    public static ImportedGpx Read(string text)
    {
        var root = Parse(text);
        if (root.Name.LocalName != "gpx")
        {
            throw new InvalidGpxException("The file is not a GPX");
        }
        XElement[] source = [.. Children(root, "trk")];
        XElement[] points = [.. source.SelectMany(t => Children(t, "trkseg")).SelectMany(s => Children(s, "trkpt")).Take(MaxPoints + 1)];
        if (points.Length == 0)
        {
            source = [.. Children(root, "rte")];
            points = [.. source.SelectMany(r => Children(r, "rtept")).Take(MaxPoints + 1)];
        }
        if (points.Length > MaxPoints)
        {
            throw new InvalidGpxException($"The GPX has more than {MaxPoints} points");
        }
        double[] latitudes = [.. points.Select(p => Coordinate(p, "lat", 90))];
        double[] longitudes = [.. points.Select(p => Coordinate(p, "lon", 180))];
        if (!latitudes.Where((_, i) => latitudes[i] != latitudes[0] || longitudes[i] != longitudes[0]).Any())
        {
            throw new InvalidGpxException("The GPX has no line: it needs at least two different points");
        }
        var line = new SegmentLine(longitudes, latitudes, [.. points.Select(Altitude)], TrackDistance.Along(latitudes, longitudes));
        // GPX 1.0 has the name of the file in its root, 1.1 in the metadata
        return new ImportedGpx(source.Concat(Children(root, "metadata")).Append(root).Select(Name).FirstOrDefault(n => n is not null), line);
    }

    private static XElement Parse(string text)
    {
        text = text.TrimStart('\uFEFF');
        try
        {
            // First on its own: building the document takes the square of its depth,
            // minutes for a small file nested on purpose
            using (var depth = XmlReader.Create(new StringReader(text), Settings))
            {
                while (depth.Read())
                {
                    if (depth.Depth > MaxDepth)
                    {
                        throw new InvalidGpxException("The file is not a GPX: its elements are nested too deep");
                    }
                }
            }
            using var reader = XmlReader.Create(new StringReader(text), Settings);
            return XDocument.Load(reader).Root!;
        }
        catch (XmlException)
        {
            // Not kept as the inner exception: its message can quote the file
            throw new InvalidGpxException("The file is not valid XML, or it has a DTD");
        }
    }

    /// <summary>By local name: GPX 1.0 and 1.1 differ in the namespace only, for what is read here.</summary>
    private static IEnumerable<XElement> Children(XElement parent, string name) => parent.Elements().Where(e => e.Name.LocalName == name);

    private static string? Name(XElement parent)
    {
        var name = Children(parent, "name").FirstOrDefault()?.Value;
        if (name is null)
        {
            return null;
        }
        name = string.Join(' ', string.Concat(name.Select(c => char.IsControl(c) ? ' ' : c)).Split(' ', StringSplitOptions.RemoveEmptyEntries));
        return name.Length > 0 ? name : null;
    }

    private static double Coordinate(XElement point, string name, double limit) =>
        Number(point.Attribute(name)?.Value) is { } value && Math.Abs(value) <= limit
            ? value
            : throw new InvalidGpxException("A point of the GPX has no valid coordinates");

    /// <summary>An altitude found nowhere on earth counts as missing: sums of huge numbers would not be numbers any more.</summary>
    private static double? Altitude(XElement point) =>
        Number(Children(point, "ele").FirstOrDefault()?.Value) is { } value and >= MinAltitude and <= MaxAltitude ? value : null;

    private static double? Number(string? text) =>
        double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var value) && double.IsFinite(value) ? value : null;
}
