using Npgsql;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin.Accounts;

/// <summary>
/// Keeps the account in place while a transaction adds rows for it, as a foreign
/// key to the user would (Orchard's tables have no unique column to point one at).
///
/// Every transaction that inserts rows calls <see cref="HoldAsync"/> first. If the
/// account is being deleted at that moment, the lock makes one wait for the other:
/// rows written first are deleted with the account (<see cref="GarminAccountCleanup"/>),
/// and a write that comes second finds no account and is refused. A plain "does the
/// user exist" would not do: Orchard commits at the end of the request, and until
/// then everyone else still sees the user.
///
/// The lock is on the user's document, not on the index row: Orchard replaces the
/// index row at every change of the user (each sign-in), but updates the document
/// in place, which FOR KEY SHARE does not block.
/// </summary>
internal sealed class AccountLock(ShellSettings shellSettings)
{
    private readonly string _sql = $"""
        SELECT 1 FROM {GarminTrackTable.Quoted(shellSettings, "Document")}
        WHERE "Id" = (SELECT "DocumentId" FROM {GarminTrackTable.Quoted(shellSettings, "UserIndex")} WHERE "UserId" = $1)
        FOR KEY SHARE
        """;

    /// <summary>Holds the account until the transaction under way on <paramref name="conn"/> ends.</summary>
    /// <exception cref="AccountDeletedException">The account no longer exists.</exception>
    public async Task HoldAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand(_sql, conn);
        cmd.Parameters.AddWithValue(userId);
        if (await cmd.ExecuteScalarAsync(ct) is null)
        {
            throw new AccountDeletedException();
        }
    }
}
