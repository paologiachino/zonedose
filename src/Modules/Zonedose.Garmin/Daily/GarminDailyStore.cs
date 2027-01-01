using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;
using static Zonedose.Garmin.Daily.GarminJson;

namespace Zonedose.Garmin.Daily;

/// <summary>
/// One day of health metrics, as Zonedose shows them: picked from what each
/// source answered for that day (null where the watch measured nothing).
/// </summary>
public sealed record GarminDay(
    DateOnly Date,
    int? RestingHeartRate,
    int? StressAverage,
    int? BodyBatteryHigh,
    int? BodyBatteryLow,
    int? BodyBatteryCharged,
    int? BodyBatteryDrained,
    int? Steps,
    string? HrvStatus,
    int? HrvLastNight,
    int? HrvWeeklyAverage,
    int? HrvBalancedLow,
    int? HrvBalancedHigh,
    int? SleepScore,
    string? SleepQuality,
    int? SleepSeconds,
    int? DeepSleepSeconds,
    int? LightSleepSeconds,
    int? RemSleepSeconds,
    int? AwakeSeconds,
    double? Vo2Max);

/// <summary>One component of the sleep score, under Garmin's name for it, with the range Garmin calls optimal.</summary>
public sealed record GarminSleepScore(string Key, int? Value, string? Quality, double? OptimalLow, double? OptimalHigh);

/// <summary>A day with the figures only its own pages show. Bedtime and wake time are the watch's local clock.</summary>
public sealed record GarminDayDetail(
    GarminDay Day,
    int? HeartRateMin,
    int? HeartRateMax,
    int? HrvFiveMinuteHigh,
    DateTime? SleepStart,
    DateTime? SleepEnd,
    int? AwakeCount,
    int? NapSeconds,
    double? SleepRespiration,
    int? SleepHeartRate,
    int? SleepSpO2Average,
    int? SleepSpO2Min,
    IReadOnlyList<GarminSleepScore> SleepScores);

/// <summary>
/// Each user's daily metrics, and the curves within a day (<see cref="GarminCurve"/>),
/// which are stored in the same table under sources of their own. Every query runs in a transaction that sets
/// zonedose.user_id first, so the RLS policy shows only that user's rows.
/// </summary>
public sealed class GarminDailyStore : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly AccountLock _account;
    private readonly string _table;
    private readonly string _progress;

    public GarminDailyStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _account = new AccountLock(shellSettings);
        _table = GarminDailyTable.Name(shellSettings);
        _progress = GarminDailyTable.ProgressName(shellSettings);
    }

    /// <summary>
    /// How far each source has been read for the user: the progress recorded
    /// by the sync, or, for data synced before progress was recorded, the
    /// latest day stored. A source missing from the answer was never read.
    /// </summary>
    public async Task<IReadOnlyDictionary<string, DateOnly>> SyncedToAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT source, max(day) FROM (
                SELECT source, synced_to AS day FROM {_progress} WHERE user_id = $1
                UNION ALL
                SELECT source, max(calendar_date) FROM {_table} WHERE user_id = $1 GROUP BY source
            ) d GROUP BY source
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        var latest = new Dictionary<string, DateOnly>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct))
            {
                latest[r.GetString(0)] = r.GetFieldValue<DateOnly>(1);
            }
        }
        await tx.CommitAsync(ct);
        return latest;
    }

    /// <summary>Records that the source has been read up to <paramref name="day"/> (never moves back).</summary>
    public async Task MarkSyncedAsync(string userId, string source, DateOnly day, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            INSERT INTO {_progress} (user_id, source, synced_to) VALUES ($1, $2, $3)
            ON CONFLICT (user_id, source) DO UPDATE SET synced_to = greatest({_progress}.synced_to, EXCLUDED.synced_to)
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(source);
        cmd.Parameters.AddWithValue(day);
        await cmd.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
    }

    /// <summary>Saves what one source answered, day by day, replacing what was there; returns how many days.</summary>
    public async Task<int> UpsertAsync(string userId, string source, IReadOnlyList<(DateOnly Date, JsonElement Data)> days, DateTimeOffset now, CancellationToken ct)
    {
        if (days.Count == 0)
        {
            return 0;
        }
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
        foreach (var (date, data) in days)
        {
            await using var cmd = new NpgsqlCommand($"""
                INSERT INTO {_table} (user_id, calendar_date, source, data, synced_at) VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (user_id, calendar_date, source) DO UPDATE SET data = EXCLUDED.data, synced_at = EXCLUDED.synced_at
                """, conn, tx);
            cmd.Parameters.AddWithValue(userId);
            cmd.Parameters.AddWithValue(date);
            cmd.Parameters.AddWithValue(source);
            cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Jsonb, Value = data.GetRawText() });
            cmd.Parameters.AddWithValue(now);
            await cmd.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return days.Count;
    }

    /// <summary>What Garmin answered for a source and a day, and when it was read; null if never read.</summary>
    public async Task<(JsonElement Data, DateTimeOffset At)?> AnswerAsync(string userId, string source, DateOnly day, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"SELECT data::text, synced_at FROM {_table} WHERE user_id = $1 AND calendar_date = $2 AND source = $3", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(day);
        cmd.Parameters.AddWithValue(source);
        (JsonElement, DateTimeOffset)? answer = null;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (await r.ReadAsync(ct))
            {
                using var json = JsonDocument.Parse(r.GetString(0));
                answer = (json.RootElement.Clone(), r.GetFieldValue<DateTimeOffset>(1));
            }
        }
        await tx.CommitAsync(ct);
        return answer;
    }

    /// <summary>The user's days from <paramref name="from"/> to <paramref name="to"/> (inclusive) that have any data, oldest first.</summary>
    public async Task<IReadOnlyList<GarminDay>> ListAsync(string userId, DateOnly from, DateOnly to, CancellationToken ct) =>
        [.. (await ReadAsync(userId, from, to, ct)).Select(d => ToDay(d.Key, d.Value))];

    /// <summary>One day with every figure stored for it; all null when there is nothing.</summary>
    public async Task<GarminDayDetail> DayAsync(string userId, DateOnly day, CancellationToken ct)
    {
        var sources = (await ReadAsync(userId, day, day, ct)).GetValueOrDefault(day) ?? [];
        var summary = sources.GetValueOrDefault(GarminDailySource.Summary.Name);
        var hrv = sources.GetValueOrDefault(GarminDailySource.Hrv.Name);
        var sleep = sources.GetValueOrDefault(GarminDailySource.Sleep.Name);
        return new GarminDayDetail(
            ToDay(day, sources),
            Int(summary, "heartRate", "minValue"),
            Int(summary, "heartRate", "maxValue"),
            Int(hrv, "lastNight5MinHigh"),
            Local(sleep, "sleepStartTimestampLocal"),
            Local(sleep, "sleepEndTimestampLocal"),
            Int(sleep, "awakeCount"),
            Int(sleep, "napTimeSeconds"),
            Number(sleep, "averageRespirationValue"),
            Int(sleep, "avgHeartRate"),
            Int(sleep, "averageSpO2Value"),
            Int(sleep, "lowestSpO2Value"),
            Find(sleep, "sleepScores") is { ValueKind: JsonValueKind.Object } scores
                ? [.. scores.EnumerateObject()
                    .Where(p => p.Name != "overall" && p.Value.ValueKind == JsonValueKind.Object)
                    .Select(p => new GarminSleepScore(p.Name, Int(p.Value, "value"), Text(p.Value, "qualifierKey"),
                        Number(p.Value, "optimalStart"), Number(p.Value, "optimalEnd")))]
                : []);
    }

    /// <summary>What each synced source answered, by day; the curves stay out, a year of them would be read for nothing.</summary>
    private async Task<SortedDictionary<DateOnly, Dictionary<string, JsonElement>>> ReadAsync(string userId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var bySource = new SortedDictionary<DateOnly, Dictionary<string, JsonElement>>();
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT calendar_date, source, data::text FROM {_table}
            WHERE user_id = $1 AND calendar_date BETWEEN $2 AND $3 AND source = ANY($4)
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(from);
        cmd.Parameters.AddWithValue(to);
        cmd.Parameters.AddWithValue(GarminDailySource.All.Select(s => s.Name).ToArray());
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct))
            {
                var date = r.GetFieldValue<DateOnly>(0);
                if (!bySource.TryGetValue(date, out var sources))
                {
                    bySource[date] = sources = [];
                }
                using var json = JsonDocument.Parse(r.GetString(2));
                sources[r.GetString(1)] = json.RootElement.Clone();
            }
        }
        await tx.CommitAsync(ct);
        return bySource;
    }

    private static GarminDay ToDay(DateOnly date, Dictionary<string, JsonElement> s)
    {
        var summary = s.GetValueOrDefault(GarminDailySource.Summary.Name);
        var hrv = s.GetValueOrDefault(GarminDailySource.Hrv.Name);
        var sleep = s.GetValueOrDefault(GarminDailySource.Sleep.Name);
        var vo2 = s.GetValueOrDefault(GarminDailySource.Vo2Max.Name);
        return new GarminDay(
            date,
            Int(summary, "heartRate", "restingValue"),
            Int(summary, "stress", "avgLevel"),
            Int(summary, "bodyBattery", "maxValue"),
            Int(summary, "bodyBattery", "minValue"),
            Int(summary, "bodyBattery", "chargedValue"),
            Int(summary, "bodyBattery", "drainedValue"),
            Int(summary, "movement", "steps"),
            Text(hrv, "status"),
            Int(hrv, "lastNightAvg"),
            Int(hrv, "weeklyAvg"),
            Int(hrv, "baseline", "balancedLow"),
            Int(hrv, "baseline", "balancedUpper"),
            Int(sleep, "sleepScores", "overall", "value"),
            Text(sleep, "sleepScores", "overall", "qualifierKey"),
            Int(sleep, "sleepTimeSeconds"),
            Int(sleep, "deepSleepSeconds"),
            Int(sleep, "lightSleepSeconds"),
            Int(sleep, "remSleepSeconds"),
            Int(sleep, "awakeSleepSeconds"),
            Number(vo2, "generic", "vo2MaxPreciseValue") ?? Number(vo2, "generic", "vo2MaxValue"));
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
