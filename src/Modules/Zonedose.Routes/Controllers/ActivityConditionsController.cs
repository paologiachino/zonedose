using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Tracks;
using Zonedose.Routes.Weather;

namespace Zonedose.Routes.Controllers;

/// <summary>
/// The weather of now near an activity already done. Here and not in the Garmin module, which
/// does not know the weather service.
/// <list type="bullet">
/// <item>GET /api/garmin/activities/{activityId}/conditions: as for a planned route. 404 not the
/// person's activity, or one without a track.</item>
/// </list>
/// </summary>
[Route("api/garmin/activities")]
public sealed class ActivityConditionsController(UserManager<IUser> userManager, GarminTrackStore tracks, WeatherClient weather)
    : ApiControllerBase(userManager)
{
    [HttpGet("{activityId:long}/conditions")]
    public async Task<IActionResult> Conditions(long activityId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await tracks.GetAsync(user!.UserId, activityId, ct) is { } track
            ? await this.ConditionsAsync(weather, SegmentGeometry.Cut(track, 0, track.Latitudes.Length - 1), ct)
            : Problem(statusCode: StatusCodes.Status404NotFound, detail: "No track for this activity");
    }
}
