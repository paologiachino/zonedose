using System.Globalization;
using System.Text.Json;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// One of the Personal API endpoints with a value per day: how to ask for a
/// range of days, how long a range Garmin accepts, and where each day is in the answer.
/// </summary>
public sealed record GarminDailySource(string Name, int MaxDays, Func<DateOnly, DateOnly, string> Path, Func<JsonElement, IEnumerable<JsonElement>> Days)
{
    /// <summary>
    /// Resting heart rate, stress, Body Battery, steps, calories, intensity
    /// minutes, respiration, pulse ox. Up to a year per request; {"data": [...]}.
    /// </summary>
    public static readonly GarminDailySource Summary = new("summary", 365,
        (from, to) => $"usersummary-service/v2/dailysummaries?startDate={Iso(from)}&endDate={Iso(to)}",
        root => Array(root, "data"));

    /// <summary>HRV status, overnight and 7-day averages, baseline; {"hrvSummaries": [...]}. Range limit not documented: 28 days.</summary>
    public static readonly GarminDailySource Hrv = new("hrv", 28,
        (from, to) => $"hrv-service/hrv/daily/{Iso(from)}/{Iso(to)}",
        root => Array(root, "hrvSummaries"));

    /// <summary>Sleep score and its components, stages, durations; a list; up to 31 days.</summary>
    public static readonly GarminDailySource Sleep = new("sleep", 31,
        (from, to) => $"sleep-service/sleep/dailySleepSummariesByDate?startDate={Iso(from)}&endDate={Iso(to)}",
        root => root.ValueKind == JsonValueKind.Array ? root.EnumerateArray() : []);

    /// <summary>VO2 max (generic, cycling, rowing); a list of {"generic": {...}, ...}. Range limit not documented: 31 days.</summary>
    public static readonly GarminDailySource Vo2Max = new("vo2max", 31,
        (from, to) => $"metrics-service/metrics/maxmet/daily/{Iso(from)}/{Iso(to)}",
        root => root.ValueKind == JsonValueKind.Array ? root.EnumerateArray() : []);

    public static readonly IReadOnlyList<GarminDailySource> All = [Summary, Hrv, Sleep, Vo2Max];

    /// <summary>The day an item is for: its calendarDate, or that of the first object inside it (VO2 max).</summary>
    public static DateOnly? DateOf(JsonElement item)
    {
        if (item.ValueKind != JsonValueKind.Object)
        {
            return null;
        }
        if (Date(item) is { } date)
        {
            return date;
        }
        foreach (var property in item.EnumerateObject())
        {
            if (property.Value.ValueKind == JsonValueKind.Object && Date(property.Value) is { } inner)
            {
                return inner;
            }
        }
        return null;
    }

    private static DateOnly? Date(JsonElement e) =>
        e.TryGetProperty("calendarDate", out var v) && v.ValueKind == JsonValueKind.String
            && DateOnly.TryParseExact(v.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
            ? d
            : null;

    private static IEnumerable<JsonElement> Array(JsonElement root, string name) =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty(name, out var list) && list.ValueKind == JsonValueKind.Array
            ? list.EnumerateArray()
            : [];

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
