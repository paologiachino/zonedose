using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Accounts.Services;

namespace Zonedose.Places.Controllers;

/// <summary>
/// Points of interest, for active users only. Each person changes only their own: one of
/// another person answers 404, shared or not, like one that does not exist.
///
/// <list type="bullet">
/// <item>GET    /api/poi: one's own, the latest saved first.</item>
/// <item>POST   /api/poi: {"name", "kind", "note", "lon", "lat", "altitude_m", "osm_ref"}: saves a
/// place, private. 200 with the one already saved for the same place of OpenStreetMap.</item>
/// <item>PUT    /api/poi/{poiId}: {"name", "kind", "note", "shared"}: changes one's own; the place stays.
/// One of kind "home" is never shared.</item>
/// <item>DELETE /api/poi/{poiId}: deletes it (204).</item>
/// <item>GET    /api/poi/shared: those the other active users share, with who shares them and without
/// their notes.</item>
/// </list>
/// </summary>
[Route("api/poi")]
public sealed class PoiController(UserManager<IUser> userManager, PoiStore pois, UserAdministration users, TimeProvider clock)
    : ApiControllerBase(userManager)
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        return error ?? Ok(await pois.ListAsync(user!.UserId, ct));
    }

    [HttpGet("shared")]
    public async Task<IActionResult> Shared(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var shared = await pois.SharedWithAsync(user!.UserId, ct);
        // Those of a disabled account are hidden, and come back with it
        var owners = (await users.ListAsync(Account.Active)).ToDictionary(u => u.UserId, Account.DisplayName);
        return Ok(shared.Where(p => owners.ContainsKey(p.UserId)).Select(p =>
            new SharedPoiOut(p.Id, p.Name, p.Kind, p.Longitude, p.Latitude, p.AltitudeMeters, owners[p.UserId])));
    }

    [HttpPost]
    public async Task<IActionResult> Add([FromBody] PoiIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (Refusal(body?.Name, body?.Kind, body?.Note, out var name, out var note) is { } refusal)
        {
            return Invalid(refusal);
        }
        if (body!.Longitude is not { } longitude || body.Latitude is not { } latitude || !PoiRules.IsPlace(longitude, latitude))
        {
            return Invalid("lon and lat must be a place on Earth, in degrees");
        }
        if (!PoiRules.IsAltitude(body.AltitudeMeters))
        {
            return Invalid("altitude_m must be metres above the sea, or null");
        }
        if (body.OsmRef is not null && !PoiRules.IsOsmRef(body.OsmRef))
        {
            return Invalid("osm_ref must be like node/123, or null");
        }
        try
        {
            var (poi, added) = await pois.AddAsync(
                user!.UserId, name, body.Kind!, note, longitude, latitude, body.AltitudeMeters, body.OsmRef, clock.GetUtcNow(), ct);
            return added ? StatusCode(StatusCodes.Status201Created, poi) : Ok(poi);
        }
        catch (TooManyPoisException exception)
        {
            return Invalid(exception.Message);
        }
        catch (AccountDeletedException)
        {
            // Deleted in the meantime: the answer every later request gets
            return Problem(statusCode: StatusCodes.Status401Unauthorized, detail: "Not signed in");
        }
    }

    [HttpPut("{poiId:long}")]
    public async Task<IActionResult> Change(long poiId, [FromBody] PoiChangeIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (Refusal(body?.Name, body?.Kind, body?.Note, out var name, out var note) is { } refusal)
        {
            return Invalid(refusal);
        }
        // Said every time: one is never shared, nor taken back, because a field was forgotten
        if (body!.Shared is not { } shared)
        {
            return Invalid("shared is required: true or false");
        }
        if (shared && body.Kind == PoiRules.Home)
        {
            return Invalid("a home is never shared");
        }
        return await pois.UpdateAsync(user!.UserId, poiId, name, body.Kind!, note, shared, ct) is { } poi ? Ok(poi) : Missing();
    }

    [HttpDelete("{poiId:long}")]
    public async Task<IActionResult> Remove(long poiId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        return error ?? (await pois.RemoveAsync(user!.UserId, poiId, ct) ? NoContent() : Missing());
    }

    /// <summary>What is wrong with these, or null, with the name and the note as they are kept.</summary>
    private static string? Refusal(string? name, string? kind, string? note, out string validName, out string? validNote)
    {
        validName = PoiRules.Name(name) ?? "";
        var noteIsRight = PoiRules.TryNote(note, out validNote);
        return validName.Length == 0 ? $"name must have 1 to {PoiRules.MaxNameLength} characters, on one line"
            : !PoiRules.Kinds.Contains(kind) ? $"kind must be one of: {string.Join(", ", PoiRules.Kinds)}"
            : !noteIsRight ? $"note must have at most {PoiRules.MaxNoteLength} characters"
            : null;
    }

    private ObjectResult Invalid(string detail) => Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: detail);

    private ObjectResult Missing() => Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such point of interest");
}

/// <summary>The body of POST /api/poi.</summary>
public sealed record PoiIn(
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("kind")] string? Kind,
    [property: JsonPropertyName("note")] string? Note,
    [property: JsonPropertyName("lon")] double? Longitude,
    [property: JsonPropertyName("lat")] double? Latitude,
    [property: JsonPropertyName("altitude_m")] double? AltitudeMeters,
    [property: JsonPropertyName("osm_ref")] string? OsmRef);

/// <summary>The body of PUT /api/poi/{poiId}: the whole of what can change.</summary>
public sealed record PoiChangeIn(
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("kind")] string? Kind,
    [property: JsonPropertyName("note")] string? Note,
    [property: JsonPropertyName("shared")] bool? Shared);

/// <summary>One of another person. No note, nor whose account it is but its name.</summary>
public sealed record SharedPoiOut(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("lon")] double Longitude,
    [property: JsonPropertyName("lat")] double Latitude,
    [property: JsonPropertyName("altitude_m")] double? AltitudeMeters,
    [property: JsonPropertyName("owner")] string? Owner);
