using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using OrchardCore.Users.Models;
using Zonedose.Accounts.Services;

namespace Zonedose.Accounts.Controllers;

/// <summary>
/// JSON API under /api. CSRF: the session cookie is SameSite=Strict, and the
/// platform module requires X-Requested-With on state-changing requests, so
/// Orchard's antiforgery tokens (meant for its Razor forms) are not used here.
/// </summary>
[ApiController]
[IgnoreAntiforgeryToken]
public abstract class ApiControllerBase(UserManager<IUser> userManager) : ControllerBase
{
    /// <summary>The signed-in user, read from the database on every request.</summary>
    protected async Task<User?> CurrentUserAsync() =>
        User.Identity?.IsAuthenticated == true ? await userManager.GetUserAsync(User) as User : null;

    /// <summary>The signed-in active user (and administrator when asked), or the error to return.</summary>
    protected async Task<(User? User, IActionResult? Error)> RequireAsync(bool admin)
    {
        var user = await CurrentUserAsync();
        if (user is null)
        {
            return (null, Problem(statusCode: StatusCodes.Status401Unauthorized, detail: "Not signed in"));
        }
        if (Account.Status(user) != Account.Active || (admin && !Account.IsAdmin(user)))
        {
            return (null, Problem(statusCode: StatusCodes.Status403Forbidden,
                detail: admin ? "Administrators only" : "The account is not active"));
        }
        return (user, null);
    }

    /// <summary>
    /// The body, or null over the limit. Counted while reading: a request sent in
    /// chunks declares no length.
    /// </summary>
    protected async Task<byte[]?> ReadBodyAsync(int maxBytes, CancellationToken ct)
    {
        if (Request.ContentLength > maxBytes)
        {
            return null;
        }
        using var body = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await Request.Body.ReadAsync(buffer, ct)) > 0)
        {
            if (body.Length + read > maxBytes)
            {
                return null;
            }
            body.Write(buffer, 0, read);
        }
        return body.ToArray();
    }

    /// <summary>The headers of an image that only its owner may see.</summary>
    protected void Protect(string cacheControl)
    {
        Response.Headers.CacheControl = cacheControl;
        Response.Headers.XContentTypeOptions = "nosniff";
    }

    /// <summary>The signed-in user as GET /api/auth/me returns it (Sportlab's fields, and the photo).</summary>
    protected static UserOut ToUser(User user, string? photoVersion) =>
        new(user.UserId, user.Email, Account.DisplayName(user), Account.Status(user), Account.Role(user), photoVersion);

    /// <summary>A user as administrators see it in the user list.</summary>
    protected static UserAdminOut ToAdminUser(User user) => new(
        user.UserId, user.Email, Account.DisplayName(user), Account.Status(user), Account.Role(user),
        Account.Get(user, Account.CreatedAt), Account.Get(user, Account.LastLoginAt),
        Account.Get(user, Account.ApprovedAt), Account.ApprovedBy(user));
}

public sealed record UserOut(
    [property: System.Text.Json.Serialization.JsonPropertyName("id")] string Id,
    [property: System.Text.Json.Serialization.JsonPropertyName("email")] string Email,
    [property: System.Text.Json.Serialization.JsonPropertyName("display_name")] string? DisplayName,
    [property: System.Text.Json.Serialization.JsonPropertyName("status")] string Status,
    [property: System.Text.Json.Serialization.JsonPropertyName("role")] string Role,
    [property: System.Text.Json.Serialization.JsonPropertyName("photo_version")] string? PhotoVersion);

public sealed record UserAdminOut(
    [property: System.Text.Json.Serialization.JsonPropertyName("id")] string Id,
    [property: System.Text.Json.Serialization.JsonPropertyName("email")] string Email,
    [property: System.Text.Json.Serialization.JsonPropertyName("display_name")] string? DisplayName,
    [property: System.Text.Json.Serialization.JsonPropertyName("status")] string Status,
    [property: System.Text.Json.Serialization.JsonPropertyName("role")] string Role,
    [property: System.Text.Json.Serialization.JsonPropertyName("created_at")] DateTimeOffset? CreatedAt,
    [property: System.Text.Json.Serialization.JsonPropertyName("last_login_at")] DateTimeOffset? LastLoginAt,
    [property: System.Text.Json.Serialization.JsonPropertyName("approved_at")] DateTimeOffset? ApprovedAt,
    [property: System.Text.Json.Serialization.JsonPropertyName("approved_by")] string? ApprovedBy);
