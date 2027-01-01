using System.Text.RegularExpressions;

namespace Zonedose.Places;

/// <summary>What can be a point of interest.</summary>
public static partial class PoiRules
{
    public const int MaxNameLength = 100;
    public const int MaxNoteLength = 1000;

    /// <summary>Where a person lives: it is never shared.</summary>
    public const string Home = "home";

    /// <summary>"destination" and "home" are for one's own only: OpenStreetMap has the others.</summary>
    public static readonly string[] Kinds = ["destination", Home, "hut", "pass", "peak", "lake", "viewpoint"];

    /// <summary>The name without spaces around it; null if nothing is left, it is too long or has control characters.</summary>
    public static string? Name(string? name) =>
        name?.Trim() is { Length: > 0 and <= MaxNameLength } valid && !valid.Any(char.IsControl) ? valid : null;

    /// <summary>The note without spaces around it, null when empty; false if it is too long or has control characters other than new lines and tabs.</summary>
    public static bool TryNote(string? note, out string? valid)
    {
        valid = note?.Trim() is { Length: > 0 } text ? text : null;
        return valid is null || (valid.Length <= MaxNoteLength && !valid.Any(c => char.IsControl(c) && c is not ('\n' or '\r' or '\t')));
    }

    public static bool IsPlace(double longitude, double latitude) =>
        double.IsFinite(longitude) && double.IsFinite(latitude) && Math.Abs(longitude) <= 180 && Math.Abs(latitude) <= 90;

    /// <summary>Null is not known, which is right too.</summary>
    public static bool IsAltitude(double? meters) => meters is null or (>= -500 and <= 9000);

    public static bool IsOsmRef(string reference) => OsmRef().IsMatch(reference);

    [GeneratedRegex(@"\A(node|way|relation)/[0-9]{1,19}\z", RegexOptions.CultureInvariant)]
    private static partial Regex OsmRef();
}
