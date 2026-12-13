using Npgsql;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;

namespace Zonedose.Garmin.Sharing;

/// <summary>
/// A person's sharing choice. <c>ConsentedAt</c> is null without consent, after
/// withdrawing it, or when it was given to an older version of the explanation:
/// all three mean nobody else sees their activities.
/// </summary>
public sealed record SharingSettings(DateTimeOffset? ConsentedAt, string DefaultVisibility);

/// <summary>
/// Each user's sharing consent. Every query runs in a transaction that sets
/// zonedose.user_id first, so the RLS policy shows only that user's row.
/// </summary>
public sealed class GarminSharingStore : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;
    private readonly AccountLock _account;
    private readonly string _table;

    public GarminSharingStore(ShellSettings shellSettings)
    {
        _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
        _account = new AccountLock(shellSettings);
        _table = GarminSharingTable.Name(shellSettings);
    }

    /// <summary>The user's choice; without a row, no consent and new activities public once they consent.</summary>
    public async Task<SharingSettings> GetAsync(string userId, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand(
            $"SELECT consented_at, consent_version, default_visibility FROM {_table} WHERE user_id = $1", conn, tx);
        cmd.Parameters.AddWithValue(userId);
        var settings = new SharingSettings(null, GarminVisibility.Public);
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (await r.ReadAsync(ct))
            {
                settings = Read(r);
            }
        }
        await tx.CommitAsync(ct);
        return settings;
    }

    /// <summary>
    /// Records the choice. Consenting keeps the date of a consent already given
    /// to the current version, otherwise it is dated <paramref name="now"/>;
    /// withdrawing clears it.
    /// </summary>
    public async Task<SharingSettings> SetAsync(string userId, bool consent, string defaultVisibility, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        await _account.HoldAsync(conn, userId, ct);
        await using var cmd = new NpgsqlCommand($"""
            INSERT INTO {_table} AS s (user_id, consented_at, consent_version, default_visibility, updated_at)
            VALUES ($1, CASE WHEN $2 THEN $4 END, CASE WHEN $2 THEN $5 END, $3, $4)
            ON CONFLICT (user_id) DO UPDATE SET
                consented_at = CASE
                    WHEN NOT $2 THEN NULL
                    WHEN s.consented_at IS NOT NULL AND s.consent_version = $5 THEN s.consented_at
                    ELSE $4 END,
                consent_version = CASE WHEN $2 THEN $5 END,
                default_visibility = $3,
                updated_at = $4
            RETURNING consented_at, consent_version, default_visibility
            """, conn, tx);
        cmd.Parameters.AddWithValue(userId);
        cmd.Parameters.AddWithValue(consent);
        cmd.Parameters.AddWithValue(defaultVisibility);
        cmd.Parameters.AddWithValue(now);
        cmd.Parameters.AddWithValue(GarminVisibility.ConsentVersion);
        SharingSettings settings;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            await r.ReadAsync(ct);
            settings = Read(r);
        }
        await tx.CommitAsync(ct);
        return settings;
    }

    private static SharingSettings Read(NpgsqlDataReader r) => new(
        !r.IsDBNull(0) && !r.IsDBNull(1) && r.GetString(1) == GarminVisibility.ConsentVersion
            ? r.GetFieldValue<DateTimeOffset>(0)
            : null,
        r.GetString(2));

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
