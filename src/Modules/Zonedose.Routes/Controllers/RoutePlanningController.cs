using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Tracks;
using Zonedose.Routes.Planning;

namespace Zonedose.Routes.Controllers;

/// <summary>
/// What the page needs to draw a route, for active users only. Nothing is kept here.
/// <list type="bullet">
/// <item>GET  /api/routes/planner: 200 when a route can be drawn, 204 without a routing engine.</item>
/// <item>POST /api/routes/legs: {"from", "to", "sport", "type"}, points as [longitude, latitude]: the
/// way between them. 422 for a wrong request, or with a <c>code</c>: <c>no_way</c>, <c>outside_area</c>. 503
/// if the engine does not answer.</item>
/// </list>
/// </summary>
[Route("api/routes")]
public sealed class RoutePlanningController(UserManager<IUser> userManager, RoutingClient routing) : ApiControllerBase(userManager)
{
    [HttpGet("planner")]
    public async Task<IActionResult> Planner()
    {
        var (_, error) = await RequireAsync(admin: false);
        return error ?? (routing.IsConfigured ? Ok(new { max_leg_m = RouteDrawing.MaxLegMeters }) : NoContent());
    }

    [HttpPost("legs")]
    public async Task<IActionResult> Leg([FromBody] RouteLegIn? body, CancellationToken ct)
    {
        var (_, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (Place(body?.From) is not { } from || Place(body?.To) is not { } to)
        {
            return Invalid("from and to must be [longitude, latitude]");
        }
        if (RouteSports.Refusal(body!.Sport, body.Type) is { } refusal)
        {
            return Invalid(refusal);
        }
        if (TrackDistance.Along([from.Latitude, to.Latitude], [from.Longitude, to.Longitude])[1] > RouteDrawing.MaxLegMeters)
        {
            return Invalid($"The two points must be at most {RouteDrawing.MaxLegMeters / 1000} km apart");
        }
        if (!routing.IsConfigured)
        {
            return Unavailable();
        }
        if (from == to)
        {
            // Not for the engine, which would look for a way round
            return Ok(ToOut(new RouteLeg([from.Longitude, to.Longitude], [from.Latitude, to.Latitude], [null, null])));
        }
        try
        {
            return Ok(ToOut(await routing.LegAsync(from, to, RoutingProfiles.Of(body.Sport!, body.Type), ct)));
        }
        catch (NoWayException exception)
        {
            var problem = new ProblemDetails { Status = StatusCodes.Status422UnprocessableEntity, Detail = exception.Message };
            problem.Extensions["code"] = exception.OutsideArea ? "outside_area" : "no_way";
            return UnprocessableEntity(problem);
        }
        catch (RoutingUnavailableException)
        {
            return Unavailable();
        }
    }

    private static (double Longitude, double Latitude)? Place(double[]? point) =>
        point is [var longitude, var latitude] && DrawnPlace.IsValid(longitude, latitude) ? (longitude, latitude) : null;

    private static RouteLegOut ToOut(RouteLeg leg) =>
        new([.. leg.Longitudes.Zip(leg.Latitudes, (lon, lat) => new[] { lon, lat })], leg.AltitudesMeters);

    private ObjectResult Invalid(string detail) => Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: detail);

    private ObjectResult Unavailable() =>
        Problem(statusCode: StatusCodes.Status503ServiceUnavailable, detail: "The way cannot be worked out now");
}

/// <summary>The body of POST /api/routes/legs.</summary>
public sealed record RouteLegIn(
    [property: JsonPropertyName("from")] double[]? From,
    [property: JsonPropertyName("to")] double[]? To,
    [property: JsonPropertyName("sport")] string? Sport,
    [property: JsonPropertyName("type")] string? Type);

/// <summary>The way between two points: <c>coordinates</c> as [longitude, latitude], with the altitudes aligned, null where not known.</summary>
public sealed record RouteLegOut(
    [property: JsonPropertyName("coordinates")] double[][] Coordinates,
    [property: JsonPropertyName("altitude_m")] double?[] AltitudesMeters);
