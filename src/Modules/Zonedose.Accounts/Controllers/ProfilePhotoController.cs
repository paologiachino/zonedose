using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;
using OrchardCore.Users;
using Zonedose.Accounts.Profile;
using Zonedose.Accounts.Services;

namespace Zonedose.Accounts.Controllers;

/// <summary>
/// The signed-in user's profile photo, for active users only. Nobody else can read it:
///
/// <list type="bullet">
/// <item>GET    /api/profile/photo: the photo, a square JPEG (404 if none).</item>
/// <item>PUT    /api/profile/photo: the body is the image itself (JPEG, PNG or WebP).
/// 413 over 2 MB, 422 if it is not an image accepted.</item>
/// <item>DELETE /api/profile/photo: deletes it (404 if none).</item>
/// <item>GET    /api/profile/photo/google: the photo of the person's Google account, for
/// the page that crops it. Fetched now, saved nowhere. 404 if the session knows
/// none, 502 if Google does not give it.</item>
/// </list>
/// </summary>
[Route("api/profile/photo")]
public sealed class ProfilePhotoController(UserManager<IUser> userManager, ProfilePhotoStore photos, GooglePhotoClient google)
    : ApiControllerBase(userManager)
{
    private const string Jpeg = "image/jpeg";

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await photos.GetAsync(user!.UserId, ct) is not { } photo)
        {
            return NoPhoto();
        }
        // The browser may keep the photo but asks every time whether it still
        // may show it: after a sign-out the next person does not get it
        Protect("private, no-cache");
        return File(photo.Image, Jpeg, lastModified: null, entityTag: new EntityTagHeaderValue($"\"{photo.Version}\""));
    }

    [HttpPut]
    public async Task<IActionResult> Set(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await ReadBodyAsync(ct) is not { } body)
        {
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge,
                detail: $"The image must be at most {ProfilePhotoImage.MaxBytes / 1024 / 1024} MB");
        }
        byte[] image;
        try
        {
            image = ProfilePhotoImage.Square(body);
        }
        catch (InvalidPhotoException)
        {
            return Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: $"The body must be a JPEG, PNG or WebP image, at most {ProfilePhotoImage.MaxSide} pixels a side");
        }
        try
        {
            return Ok(new ProfilePhotoOut(await photos.SetAsync(user!.UserId, image, ct)));
        }
        catch (AccountDeletedException)
        {
            // Deleted while the photo was being sent: the answer every later request gets
            return Problem(statusCode: StatusCodes.Status401Unauthorized, detail: "Not signed in");
        }
    }

    [HttpDelete]
    public async Task<IActionResult> Delete(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await photos.DeleteAsync(user!.UserId, ct) ? NoContent() : NoPhoto();
    }

    [HttpGet("google")]
    public async Task<IActionResult> GetFromGoogle(CancellationToken ct)
    {
        var (_, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var session = await HttpContext.AuthenticateAsync(IdentityConstants.ApplicationScheme);
        if (GooglePhotoAddress.Recall(session.Properties) is not { } address)
        {
            return Problem(statusCode: StatusCodes.Status404NotFound,
                detail: "No Google photo known for this session; signing in again asks Google for it");
        }
        try
        {
            var image = await google.FetchAsync(address, ct);
            Protect("no-store");
            return File(image, Jpeg);
        }
        catch (GooglePhotoUnavailableException)
        {
            return Problem(statusCode: StatusCodes.Status502BadGateway, detail: "Google did not give the photo, try again later");
        }
    }

    /// <summary>
    /// The body, or null over the limit. Counted while reading: a request sent in
    /// chunks declares no length.
    /// </summary>
    private async Task<byte[]?> ReadBodyAsync(CancellationToken ct)
    {
        if (Request.ContentLength > ProfilePhotoImage.MaxBytes)
        {
            return null;
        }
        using var body = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await Request.Body.ReadAsync(buffer, ct)) > 0)
        {
            if (body.Length + read > ProfilePhotoImage.MaxBytes)
            {
                return null;
            }
            body.Write(buffer, 0, read);
        }
        return body.ToArray();
    }

    private void Protect(string cacheControl)
    {
        Response.Headers.CacheControl = cacheControl;
        Response.Headers.XContentTypeOptions = "nosniff";
    }

    private ObjectResult NoPhoto() => Problem(statusCode: StatusCodes.Status404NotFound, detail: "No profile photo");
}

public sealed record ProfilePhotoOut(
    [property: JsonPropertyName("version")] string Version);
