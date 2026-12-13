using OrchardCore.Users.Handlers;
using OrchardCore.Users.Models;

namespace Zonedose.Accounts.Profile;

/// <summary>Deletes the photo of an account deleted from Orchard's admin: nothing else would.</summary>
public sealed class ProfilePhotoCleanup(ProfilePhotoStore photos) : UserEventHandlerBase
{
    public override async Task DeletedAsync(UserDeleteContext context)
    {
        if (context.User is User user)
        {
            await photos.DeleteAsync(user.UserId, CancellationToken.None);
        }
    }
}
