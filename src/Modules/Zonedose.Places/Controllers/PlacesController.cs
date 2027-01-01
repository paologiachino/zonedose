using System.Globalization;
using System.IO.Compression;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Places.OpenStreetMap;

namespace Zonedose.Places.Controllers;

/// <summary>
/// GET /api/places: all the places copied from OpenStreetMap, for active users only. One
/// answer for everybody, kept by the browser until it changes: no request says where a
/// person is looking. 204 when there is no copy.
/// </summary>
[Route("api/places")]
public sealed class PlacesController(UserManager<IUser> userManager, PlaceStore places) : ApiControllerBase(userManager)
{
    [HttpGet]
    public async Task<IActionResult> All(CancellationToken ct)
    {
        var (_, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await places.PackedAsync(ct) is not { } packed)
        {
            return NoContent();
        }
        var compressed = Request.GetTypedHeaders().AcceptEncoding.Any(e => e.Value == "gzip" && e.Quality is null or > 0);
        Response.Headers.CacheControl = "private, no-cache";
        Response.Headers.Vary = HeaderNames.AcceptEncoding;
        if (compressed)
        {
            Response.Headers.ContentEncoding = "gzip";
        }
        // It answers 304 by itself to who already has it
        var tag = new EntityTagHeaderValue(string.Create(
            CultureInfo.InvariantCulture, $"\"{packed.RenewedAt.UtcTicks:x}{(compressed ? "-gzip" : "")}\""));
        return File(compressed ? packed.Compressed : await PlainAsync(packed.Compressed, ct), "application/json", lastModified: null, tag);
    }

    private static async Task<byte[]> PlainAsync(byte[] compressed, CancellationToken ct)
    {
        await using var gzip = new GZipStream(new MemoryStream(compressed), CompressionMode.Decompress);
        using var plain = new MemoryStream();
        await gzip.CopyToAsync(plain, ct);
        return plain.ToArray();
    }
}
