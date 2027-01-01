using Npgsql;
using OrchardCore.Users.Handlers;
using OrchardCore.Users.Models;
using YesSql;

namespace Zonedose.Places;

/// <summary>
/// Deletes the points of interest of an account deleted from Orchard's admin: nothing else
/// would. A disabled account keeps them.
///
/// It runs in Orchard's own transaction, like the cleanups of the other modules
/// (decision 0002): the account and its data go together or not at all.
/// </summary>
public sealed class PoiCleanup(ISession session, PoiStore pois) : UserEventHandlerBase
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
            await pois.DeleteAllAsync(conn, user.UserId, CancellationToken.None);
        }
        catch
        {
            // Orchard logs what a handler throws and carries on: without this it
            // would commit the deletion of the user and leave the places behind
            await session.CancelAsync();
            throw;
        }
    }
}
