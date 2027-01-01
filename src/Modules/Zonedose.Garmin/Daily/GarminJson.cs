using System.Globalization;
using System.Text.Json;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// Reads values out of Garmin's stored answers: null for whatever is missing or
/// of another kind, never an exception, because the answers are kept as they came.
/// </summary>
internal static class GarminJson
{
    public static JsonElement? Find(JsonElement e, params string[] path)
    {
        foreach (var name in path)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out e))
            {
                return null;
            }
        }
        return e;
    }

    public static double? Number(JsonElement e, params string[] path) =>
        Find(e, path) is { ValueKind: JsonValueKind.Number } v ? v.GetDouble() : null;

    public static int? Int(JsonElement e, params string[] path) =>
        Number(e, path) is { } d ? (int)Math.Round(d) : null;

    public static string? Text(JsonElement e, params string[] path) =>
        Find(e, path) is { ValueKind: JsonValueKind.String } v ? v.GetString() : null;

    public static IEnumerable<JsonElement> Items(JsonElement e, params string[] path) =>
        Find(e, path) is { ValueKind: JsonValueKind.Array } v ? v.EnumerateArray() : [];

    /// <summary>A moment in UTC, in any of the forms <see cref="Moment"/> reads.</summary>
    public static DateTime? Utc(JsonElement e, params string[] path) =>
        Find(e, path) is { } v ? Moment(v)?.UtcDateTime : null;

    /// <summary>A local time as the watch's clock showed it: an offset, if written, is not applied.</summary>
    public static DateTime? Local(JsonElement e, params string[] path) =>
        Find(e, path) is { } v ? Moment(v)?.DateTime : null;

    /// <summary>
    /// Garmin writes times in several ways, not all described: milliseconds
    /// since 1970 (as a number or as text), ISO 8601 with or without an offset
    /// (none: taken as written), or an object with one of those in "date".
    /// </summary>
    private static DateTimeOffset? Moment(JsonElement e)
    {
        if (e.ValueKind == JsonValueKind.Object)
        {
            return e.TryGetProperty("date", out var date) && date.ValueKind != JsonValueKind.Object ? Moment(date) : null;
        }
        if (e.ValueKind == JsonValueKind.Number)
        {
            return e.TryGetInt64(out var ms) ? FromMilliseconds(ms) : null;
        }
        if (e.ValueKind != JsonValueKind.String || e.GetString() is not { } text)
        {
            return null;
        }
        if (long.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var digits))
        {
            return FromMilliseconds(digits);
        }
        return DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed) ? parsed : null;
    }

    private static DateTimeOffset? FromMilliseconds(long ms) =>
        ms is > 0 and < 253_402_300_800_000 ? DateTimeOffset.FromUnixTimeMilliseconds(ms) : null;
}
