using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Keys;

namespace Zonedose.Garmin.Controllers;

/// <summary>
/// The signed-in user's Garmin Connect Personal API key, for active users only:
///
/// <list type="bullet">
/// <item>GET    /api/garmin/key: whether a key is saved, when, and how the last sync went. Never the key.</item>
/// <item>PUT    /api/garmin/key: {"api_key": "..."} checks it with Garmin, then saves it,
/// replacing any previous one. 422 if Garmin refuses it, 502 if Garmin cannot be reached.</item>
/// <item>DELETE /api/garmin/key: forgets it (404 if none).</item>
/// </list>
/// The person creates the key on Garmin Connect (Settings, Personal API Key); it
/// expires after the period they chose there, and Garmin emails them before.
/// </summary>
[Route("api/garmin/key")]
public sealed class GarminKeyController(UserManager<IUser> userManager, GarminKeyStore keys, GarminClient garmin)
    : ApiControllerBase(userManager)
{
    /// <summary>Longer than any key Garmin issues, short enough to refuse junk.</summary>
    public const int MaxKeyLength = 1024;

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return Ok(ToOut(await keys.GetStatusAsync(user!.UserId, ct)));
    }

    [HttpPut]
    public async Task<IActionResult> Set([FromBody] GarminKeyIn body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var key = body.ApiKey?.Trim();
        if (!IsPlausibleKey(key))
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: $"api_key must be the key shown by Garmin Connect: printable characters, no spaces, at most {MaxKeyLength}");
        }
        try
        {
            // Asking for a token is the cheapest call that proves the key works
            _ = await garmin.GetAccessTokenAsync(key!, ct);
        }
        catch (GarminKeyRejectedException)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: "Garmin refused this key: check that it was copied whole and has not expired or been revoked");
        }
        catch (GarminUnavailableException)
        {
            return Problem(statusCode: StatusCodes.Status502BadGateway,
                detail: "Garmin could not be reached to check the key; nothing was saved, try again later");
        }
        return Ok(ToOut(await keys.SetAsync(user!.UserId, key!, ct)));
    }

    [HttpDelete]
    public async Task<IActionResult> Delete(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await keys.DeleteAsync(user!.UserId, ct)
            ? NoContent()
            : Problem(statusCode: StatusCodes.Status404NotFound, detail: "No Garmin key saved");
    }

    /// <summary>Garmin's key format is not documented: refuse only what cannot be a key.</summary>
    private static bool IsPlausibleKey(string? key) =>
        !string.IsNullOrEmpty(key) && key.Length <= MaxKeyLength && key.All(c => c is > ' ' and < '\u007f');

    private static GarminKeyOut ToOut(GarminKeyStatus? status) =>
        new(status is not null, status?.CreatedAt, status?.UpdatedAt, status?.LastSyncAt, status?.LastSyncError, status?.KeyRejected ?? false);
}

public sealed record GarminKeyIn(
    [property: JsonPropertyName("api_key")] string? ApiKey);

public sealed record GarminKeyOut(
    [property: JsonPropertyName("connected")] bool Connected,
    [property: JsonPropertyName("created_at")] DateTimeOffset? CreatedAt,
    [property: JsonPropertyName("updated_at")] DateTimeOffset? UpdatedAt,
    [property: JsonPropertyName("last_sync_at")] DateTimeOffset? LastSyncAt,
    [property: JsonPropertyName("last_sync_error")] string? LastSyncError,
    [property: JsonPropertyName("key_rejected")] bool KeyRejected);
