using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Sharing;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's consent to share their activities with the other
/// approved accounts (decision 0004), for active users only:
///
/// <list type="bullet">
/// <item>GET /api/garmin/sharing: when the consent was given (null: none, withdrawn,
/// or given to an older version of the explanation) and the visibility new
/// activities get while it is active.</item>
/// <item>PUT /api/garmin/sharing: {"consent": true|false, "default_visibility":
/// "public"|"private"}; 422 if either is missing or the visibility is unknown.
/// Withdrawing hides every activity at once and keeps each one's own choice.</item>
/// </list>
/// Nobody sees anyone else's activities yet: the first reader is the segment
/// leaderboards. What others will see is <c>SharedActivity</c>.
/// </summary>
[Route("api/garmin/sharing")]
public sealed class GarminSharingController(UserManager<IUser> userManager, GarminSharingStore sharing, TimeProvider clock)
    : ApiControllerBase(userManager)
{
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return Ok(ToOut(await sharing.GetAsync(user!.UserId, ct)));
    }

    [HttpPut]
    public async Task<IActionResult> Set([FromBody] GarminSharingIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body?.Consent is not { } consent
            || body.DefaultVisibility is not { } defaultVisibility
            || !GarminVisibility.All.Contains(defaultVisibility))
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: $"consent must be true or false and default_visibility one of {string.Join(", ", GarminVisibility.All)}");
        }
        return Ok(ToOut(await sharing.SetAsync(user!.UserId, consent, defaultVisibility, clock.GetUtcNow(), ct)));
    }

    private static GarminSharingOut ToOut(SharingSettings s) => new(s.ConsentedAt, s.DefaultVisibility);
}

public sealed record GarminSharingIn(
    [property: JsonPropertyName("consent")] bool? Consent,
    [property: JsonPropertyName("default_visibility")] string? DefaultVisibility);

public sealed record GarminSharingOut(
    [property: JsonPropertyName("consented_at")] DateTimeOffset? ConsentedAt,
    [property: JsonPropertyName("default_visibility")] string DefaultVisibility);
