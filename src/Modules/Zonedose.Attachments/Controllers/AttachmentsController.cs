using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Accounts.Profile;
using Zonedose.Accounts.Services;

namespace Zonedose.Attachments.Controllers;

/// <summary>
/// Photos and Instagram posts on one's own activities and points of interest, for active users only.
/// Nobody else sees them, whether the activity is public or the point shared: what is of another
/// person answers 404, like what does not exist. <c>{on}</c> is "activity" or "poi".
///
/// <list type="bullet">
/// <item>GET    /api/attachments/{on}/{id}: {"photos", "posts"}, the oldest first.</item>
/// <item>POST   /api/attachments/{on}/{id}/photos: the body is the image itself (JPEG, PNG or WebP).
/// 413 over 2 MB, 422 if it is not an image accepted or there is no room.</item>
/// <item>POST   /api/attachments/{on}/{id}/posts: {"url", "title"}. Instagram is never called.</item>
/// <item>GET    /api/attachments/photos/{photoId} and .../thumbnail: the JPEG.</item>
/// <item>PUT    /api/attachments/photos/{photoId}: {"caption"}, null or empty to take it away (204).</item>
/// <item>DELETE /api/attachments/photos/{photoId} and /api/attachments/posts/{postId} (204).</item>
/// </list>
/// </summary>
[Route("api/attachments")]
public sealed class AttachmentsController(UserManager<IUser> userManager, AttachmentStore attachments, TimeProvider clock)
    : ApiControllerBase(userManager)
{
    /// <summary>Longest side of a photo kept, in pixels.</summary>
    private const int LongestSide = 1600;

    private const int ThumbnailSide = 320;

    [HttpGet("{on}/{id:long}")]
    public async Task<IActionResult> List(string on, long id, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return Target(on) is { } target && await attachments.ListAsync(user!.UserId, target, id, ct) is { } found ? Ok(found) : Missing();
    }

    [HttpPost("{on}/{id:long}/photos")]
    public async Task<IActionResult> AddPhoto(string on, long id, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (Target(on) is not { } target)
        {
            return Missing();
        }
        if (await ReadBodyAsync(ProfilePhotoImage.MaxBytes, ct) is not { } body)
        {
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge,
                detail: $"The image must be at most {ProfilePhotoImage.MaxBytes / 1024 / 1024} MB");
        }
        byte[] image, thumbnail;
        try
        {
            (image, thumbnail) = ProfilePhotoImage.WithThumbnail(body, LongestSide, ThumbnailSide);
        }
        catch (InvalidPhotoException)
        {
            return Invalid($"The body must be a JPEG, PNG or WebP image, at most {ProfilePhotoImage.MaxSide} pixels a side");
        }
        return await AddedAsync(() => attachments.AddPhotoAsync(user!.UserId, target, id, image, thumbnail, clock.GetUtcNow(), ct));
    }

    [HttpPost("{on}/{id:long}/posts")]
    public async Task<IActionResult> AddPost(string on, long id, [FromBody] PostIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (Target(on) is not { } target)
        {
            return Missing();
        }
        if (AttachmentRules.InstagramPost(body?.Url) is not { } url)
        {
            return Invalid("url must be the address of a post or of a reel of Instagram");
        }
        if (AttachmentRules.Title(body?.Title) is not { } title)
        {
            return Invalid($"title must have 1 to {AttachmentRules.MaxTitleLength} characters, on one line");
        }
        return await AddedAsync(() => attachments.AddPostAsync(user!.UserId, target, id, url, title, clock.GetUtcNow(), ct));
    }

    [HttpGet("photos/{photoId:long}")]
    public Task<IActionResult> Image(long photoId, CancellationToken ct) => ImageAsync(photoId, thumbnail: false, ct);

    [HttpGet("photos/{photoId:long}/thumbnail")]
    public Task<IActionResult> Thumbnail(long photoId, CancellationToken ct) => ImageAsync(photoId, thumbnail: true, ct);

    [HttpPut("photos/{photoId:long}")]
    public async Task<IActionResult> Caption(long photoId, [FromBody] CaptionIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (!AttachmentRules.TryCaption(body?.Caption, out var caption))
        {
            return Invalid($"caption must have at most {AttachmentRules.MaxCaptionLength} characters, on one line");
        }
        return await attachments.CaptionAsync(user!.UserId, photoId, caption, ct) ? NoContent() : Missing();
    }

    [HttpDelete("photos/{photoId:long}")]
    public async Task<IActionResult> RemovePhoto(long photoId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        return error ?? (await attachments.RemovePhotoAsync(user!.UserId, photoId, ct) ? NoContent() : Missing());
    }

    [HttpDelete("posts/{postId:long}")]
    public async Task<IActionResult> RemovePost(long postId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        return error ?? (await attachments.RemovePostAsync(user!.UserId, postId, ct) ? NoContent() : Missing());
    }

    private async Task<IActionResult> ImageAsync(long photoId, bool thumbnail, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await attachments.ImageAsync(user!.UserId, photoId, thumbnail, ct) is not { } image)
        {
            return Missing();
        }
        // The browser may keep it but asks every time whether it still may show it: after a sign-out
        // the next person does not get it. The image of an id never changes, so the id is its version
        Protect("private, no-cache");
        return File(image, "image/jpeg", lastModified: null, entityTag: new EntityTagHeaderValue($"\"{photoId}\""));
    }

    /// <summary>The answer to an addition.</summary>
    private async Task<IActionResult> AddedAsync<T>(Func<Task<T?>> add) where T : class
    {
        try
        {
            return await add() is { } added ? StatusCode(StatusCodes.Status201Created, added) : Missing();
        }
        catch (TooManyAttachmentsException exception)
        {
            return Invalid(exception.Message);
        }
        catch (AccountDeletedException)
        {
            // Deleted in the meantime: the answer every later request gets
            return Problem(statusCode: StatusCodes.Status401Unauthorized, detail: "Not signed in");
        }
    }

    private static AttachedTo? Target(string on) => on switch
    {
        "activity" => AttachedTo.Activity,
        "poi" => AttachedTo.Poi,
        _ => null,
    };

    private ObjectResult Invalid(string detail) => Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: detail);

    private ObjectResult Missing() => Problem(statusCode: StatusCodes.Status404NotFound, detail: "Not found");
}

/// <summary>The body of POST /api/attachments/{on}/{id}/posts.</summary>
public sealed record PostIn(
    [property: JsonPropertyName("url")] string? Url,
    [property: JsonPropertyName("title")] string? Title);

/// <summary>The body of PUT /api/attachments/photos/{photoId}.</summary>
public sealed record CaptionIn(
    [property: JsonPropertyName("caption")] string? Caption);
