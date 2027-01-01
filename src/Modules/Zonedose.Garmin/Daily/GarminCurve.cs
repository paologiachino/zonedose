using System.Globalization;
using System.Text.Json;

namespace Zonedose.Garmin.Daily;

/// <summary>What charged or drained the Body Battery: Garmin's type (SLEEP, ACTIVITY, STRESS, RECOVERY, NAP) and the points it was worth.</summary>
public sealed record GarminCurveEvent(string Type, DateTime Start, int DurationSeconds, int? Impact);

/// <summary>The readings of one day, in order of time; a null value is a gap. Times are the watch's local clock.</summary>
public sealed record GarminCurvePoints(IReadOnlyList<(DateTime Time, int? Value)> Points, IReadOnlyList<GarminCurveEvent> Events);

/// <summary>
/// A measure with its readings within a day: the source its answers are stored
/// under, how to ask Garmin for a day, and how to read the answer.
/// </summary>
public sealed record GarminCurve(string Name, string Source, Func<DateOnly, string> Path, Func<DateOnly, JsonElement, GarminCurvePoints> Read)
{
    /// <summary>The HRV readings of the night, with their local time.</summary>
    public static readonly GarminCurve Hrv = new("hrv", "hrv_readings",
        day => $"hrv-service/hrv/{Iso(day)}",
        (_, answer) => Points(GarminJson.Items(answer, "hrvReadings")
            .Select(r => (GarminJson.Local(r, "readingTimeLocal"), GarminJson.Int(r, "hrvValue")))));

    /// <summary>
    /// Asked by quarters of an hour: "chunks" is documented as the lowest and
    /// highest reading of each interval, while what comes without it is not described.
    /// </summary>
    public static readonly GarminCurve BodyBattery = new("body-battery", "body_battery",
        day => $"wellness-service/wellness/bodyBattery/reports/daily?startDate={Iso(day)}&endDate={Iso(day)}&chunks=96",
        (day, answer) =>
        {
            // One day was asked for: a list with one report
            var report = answer.ValueKind == JsonValueKind.Array ? answer.EnumerateArray().FirstOrDefault() : answer;
            var offset = Offset(day, report);
            var points = Rows(report, "bodyBatteryValuesArray", "bodyBatteryValueDescriptorDTOList",
                "bodyBatteryValueDescriptorIndex", "bodyBatteryValueDescriptorKey", "bodyBatteryLevel", offset);
            var events = GarminJson.Items(report, "bodyBatteryActivityEvent")
                .Select(e => (Type: GarminJson.Text(e, "eventType"), Start: GarminJson.Utc(e, "eventStartTimeGmt"),
                    Seconds: (int)Math.Clamp((GarminJson.Number(e, "durationInMilliseconds") ?? 0) / 1000, 0, 172_800),
                    Impact: GarminJson.Int(e, "bodyBatteryImpact")))
                .Where(e => e.Type is not null && e.Start is not null)
                .Select(e => new GarminCurveEvent(e.Type!, e.Start!.Value + offset, e.Seconds, e.Impact))
                .OrderBy(e => e.Start);
            return Points(points) with { Events = [.. events] };
        });

    /// <summary>The heart rate along the day.</summary>
    public static readonly GarminCurve HeartRate = new("heart-rate", "heart_rate",
        day => $"wellness-service/wellness/dailyHeartRate?date={Iso(day)}",
        (day, answer) => Points(Rows(answer, "heartRateValues", "heartRateValueDescriptors", "index", "key", "heartrate", Offset(day, answer))));

    public static readonly IReadOnlyList<GarminCurve> All = [Hrv, BodyBattery, HeartRate];

    private static GarminCurvePoints Points(IEnumerable<(DateTime? Time, int? Value)> readings) =>
        // One value per moment: the lowest and highest of a flat interval are the same reading
        new([.. readings.Where(r => r.Time is not null).Select(r => (r.Time!.Value, r.Value)).DistinctBy(r => r.Item1).OrderBy(r => r.Item1)], []);

    /// <summary>Rows of columns described apart: which one is the time and which the value comes from the descriptors.</summary>
    private static IEnumerable<(DateTime?, int?)> Rows(
        JsonElement answer, string rows, string descriptors, string indexName, string keyName, string valueKey, TimeSpan offset)
    {
        var columns = GarminJson.Items(answer, descriptors).ToArray();
        int? Column(string key) => columns
            .Where(c => string.Equals(GarminJson.Text(c, keyName), key, StringComparison.OrdinalIgnoreCase))
            .Select(c => GarminJson.Int(c, indexName)).FirstOrDefault();
        if (Column("timestamp") is not (>= 0 and { } time) || Column(valueKey) is not (>= 0 and { } value))
        {
            return [];
        }
        return GarminJson.Items(answer, rows)
            .Where(r => r.ValueKind == JsonValueKind.Array && r.GetArrayLength() > Math.Max(time, value))
            .Select(r => (GarminJson.Utc(r[time]) + offset, GarminJson.Int(r[value])));
    }

    /// <summary>
    /// How far the watch's clock was from UTC that day: the difference between
    /// the two starts of the day Garmin gives; when they are the same (the
    /// local one may be written in UTC too), from the day starting at local midnight.
    /// </summary>
    private static TimeSpan Offset(DateOnly day, JsonElement answer)
    {
        if (GarminJson.Utc(answer, "startTimestampGMT") is not { } utc)
        {
            return TimeSpan.Zero;
        }
        var offset = (GarminJson.Local(answer, "startTimestampLocal") ?? utc) - utc;
        if (offset == TimeSpan.Zero)
        {
            offset = day.ToDateTime(TimeOnly.MinValue) - utc;
        }
        // No place on Earth is further from UTC than this
        return offset.Duration() <= TimeSpan.FromHours(14) ? offset : TimeSpan.Zero;
    }

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
