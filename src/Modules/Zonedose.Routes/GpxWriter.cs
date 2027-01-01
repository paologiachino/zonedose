using System.Globalization;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using Zonedose.Garmin.Segments;

namespace Zonedose.Routes;

/// <summary>Writes a route as GPX 1.1: its name, line and altitudes, without times, since nobody has done it yet.</summary>
public static class GpxWriter
{
    private static readonly XNamespace Gpx = "http://www.topografix.com/GPX/1/1";

    public static string Write(string name, SegmentLine line)
    {
        // The few characters XML cannot have would stop the writer
        var written = string.Concat(name.Where(c => char.IsSurrogate(c) || XmlConvert.IsXmlChar(c)));
        var document = new XDocument(new XElement(Gpx + "gpx",
            new XAttribute("version", "1.1"),
            new XAttribute("creator", "Zonedose"),
            new XElement(Gpx + "metadata", new XElement(Gpx + "name", written)),
            new XElement(Gpx + "trk",
                new XElement(Gpx + "name", written),
                new XElement(Gpx + "trkseg", line.Longitudes.Select((longitude, i) => new XElement(Gpx + "trkpt",
                    new XAttribute("lat", Number(line.Latitudes[i])),
                    new XAttribute("lon", Number(longitude)),
                    line.AltitudesMeters[i] is { } altitude ? new XElement(Gpx + "ele", Number(altitude)) : null))))));
        using var text = new Utf8Text();
        document.Save(text);
        return text.ToString();
    }

    /// <summary>The name of the route without what Windows, macOS or Linux refuse in a file name.</summary>
    public static string FileName(string name)
    {
        var safe = string.Concat(name.Select(c => char.IsControl(c) || "/\\:*?\"<>|".Contains(c) ? '-' : c)).TrimStart('.');
        return $"{(safe.Length > 0 ? safe : "percorso")}.gpx";
    }

    /// <summary>With every digit, and never with an exponent, which GPX does not have.</summary>
    private static string Number(double value)
    {
        var text = value.ToString("R", CultureInfo.InvariantCulture);
        return text.Contains('E') ? value.ToString("0.####################", CultureInfo.InvariantCulture) : text;
    }

    /// <summary>The first line of the file says its encoding, and that is the writer's.</summary>
    private sealed class Utf8Text() : StringWriter(CultureInfo.InvariantCulture)
    {
        public override Encoding Encoding => Encoding.UTF8;
    }
}
