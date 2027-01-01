using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Segments;
using Zonedose.Routes.Planning;
using Zonedose.Routes.Weather;

namespace Zonedose.Routes.Controllers;

/// <summary>
/// The weather near a line that is not a saved route: one being drawn, or a segment.
/// <list type="bullet">
/// <item>POST /api/routes/conditions: {"points": [{"lon", "lat", "altitude_m", "from_start_m"}]},
/// the start, the highest point if known and the finish, in the order met: never the whole line.
/// The answer is that of a route. 422 for anything else, 204 without a weather service, 503 if it
/// does not answer.</item>
/// </list>
/// The points are neither kept nor logged.
/// </summary>
[Route("api/routes/conditions")]
public sealed class LineConditionsController(UserManager<IUser> userManager, WeatherClient weather) : ApiControllerBase(userManager)
{
    [HttpPost]
    public async Task<IActionResult> Conditions([FromBody] LineConditionsIn? body, CancellationToken ct)
    {
        var (_, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return Line(body?.Points) is { } line
            ? await this.ConditionsAsync(weather, line, ct)
            : Problem(statusCode: StatusCodes.Status422UnprocessableEntity,
                detail: "points must be 2 or 3 places with lon, lat and from_start_m, in the order met");
    }

    private static SegmentLine? Line(LinePlaceIn?[]? points)
    {
        if (points is not { Length: 2 or 3 })
        {
            return null;
        }
        var before = 0.0;
        foreach (var point in points)
        {
            if (point is not { Longitude: { } longitude, Latitude: { } latitude, FromStartMeters: { } fromStart }
                || !DrawnPlace.IsValid(longitude, latitude) || !double.IsFinite(fromStart) || fromStart < before)
            {
                return null;
            }
            before = fromStart;
        }
        return new SegmentLine(
            [.. points.Select(p => p!.Longitude!.Value)], [.. points.Select(p => p!.Latitude!.Value)],
            [.. points.Select(p => DrawnPlace.Altitude(p!.AltitudeMeters))], [.. points.Select(p => p!.FromStartMeters!.Value)]);
    }
}

/// <summary>The body of POST /api/routes/conditions.</summary>
public sealed record LineConditionsIn([property: JsonPropertyName("points")] LinePlaceIn?[]? Points);

/// <summary>A place of the line; no altitude where it is not known.</summary>
public sealed record LinePlaceIn(
    [property: JsonPropertyName("lon")] double? Longitude,
    [property: JsonPropertyName("lat")] double? Latitude,
    [property: JsonPropertyName("altitude_m")] double? AltitudeMeters,
    [property: JsonPropertyName("from_start_m")] double? FromStartMeters);
