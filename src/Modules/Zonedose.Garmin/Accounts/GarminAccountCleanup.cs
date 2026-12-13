using Npgsql;
using OrchardCore.Environment.Shell;
using OrchardCore.Users.Handlers;
using OrchardCore.Users.Models;
using YesSql;
using Zonedose.Accounts.Services;

namespace Zonedose.Garmin.Accounts;

/// <summary>
/// Deletes the Garmin data of an account deleted from Orchard's admin: nothing
/// else would. A disabled account keeps it.
///
/// It runs in Orchard's own transaction, which commits at the end of the request,
/// so the account and its data go together or not at all. Orchard has already
/// deleted the user in it, which waited for the writes under way and holds back
/// the new ones (<see cref="AccountLock"/>).
/// </summary>
public sealed class GarminAccountCleanup(ISession session, ShellSettings shellSettings) : UserEventHandlerBase
{
    public override async Task DeletedAsync(UserDeleteContext context)
    {
        if (context.User is not User user)
        {
            return;
        }
        try
        {
            var conn = (NpgsqlConnection)(await session.BeginTransactionAsync()).Connection!;
            await RowSecurity.SetUserAsync(conn, user.UserId, CancellationToken.None);
            foreach (var table in GarminAccountTables.All(shellSettings))
            {
                await using var cmd = new NpgsqlCommand($"DELETE FROM {table} WHERE user_id = $1", conn);
                cmd.Parameters.AddWithValue(user.UserId);
                await cmd.ExecuteNonQueryAsync();
            }
        }
        catch
        {
            // Orchard logs what a handler throws and carries on: without this it
            // would commit the deletion of the user and leave the data behind
            await session.CancelAsync();
            throw;
        }
    }
}
