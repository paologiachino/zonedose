using Npgsql;
using OrchardCore.Users.Handlers;
using OrchardCore.Users.Models;
using YesSql;

namespace Zonedose.Accounts.Profile;

/// <summary>
/// Deletes the photo of an account deleted from Orchard's admin: nothing else would.
/// A disabled account keeps it.
///
/// It runs in Orchard's own transaction, which commits at the end of the request,
/// so the account and its photo go together or not at all. Orchard has already
/// deleted the user in it, which waited for an upload under way and holds back
/// the new ones (<see cref="Services.AccountLock"/>).
/// </summary>
public sealed class ProfilePhotoCleanup(ISession session, ProfilePhotoStore photos) : UserEventHandlerBase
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
            await photos.DeleteAsync(conn, user.UserId, CancellationToken.None);
        }
        catch
        {
            // Orchard logs what a handler throws and carries on: without this it
            // would commit the deletion of the user and leave the photo behind.
            // The cancellation holds for the whole session: the handlers of the
            // other modules cannot commit their part either
            await session.CancelAsync();
            throw;
        }
    }
}
