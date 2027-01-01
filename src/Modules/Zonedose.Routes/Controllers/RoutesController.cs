using System.Net;
using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;
using OrchardCore.Users;
using Zonedose.Accounts.Controllers;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Segments;
using Zonedose.Routes.Planning;
using Zonedose.Routes.Weather;

namespace Zonedose.Routes.Controllers;

/// <summary>
/// The signed-in user's planned routes, for active users only. Nobody sees anyone
/// else's: a route of another person answers 404, like one that does not exist.
///
/// <list type="bullet">
/// <item>GET    /api/routes: the routes, latest imported first, without their lines.</item>
/// <item>POST   /api/routes: {"gpx", "sport", "type", "name"}: a route from the text of a GPX
/// file, which is not kept. Without a name, that of the file. 413 over 5 MB, 422 for
/// a file that is not a usable GPX, a wrong sport or type, or a bad name.</item>
/// <item>POST   /api/routes/drawn: {"name", "sport", "type", "points", "coordinates", "altitude_m"}: a
/// route drawn on the map, saved as sent. 422 for anything that is not right.</item>
/// <item>PUT    /api/routes/{routeId}/drawing: the same body, in the place of a drawn route. 409 for
/// an imported one.</item>
/// <item>GET    /api/routes/{routeId}: one route with its line, the person's segments on it and the
/// points it was drawn with.</item>
/// <item>GET    /api/routes/{routeId}/gpx: the file to download.</item>
/// <item>GET    /api/routes/{routeId}/conditions: the weather measured near its start, highest
/// point and finish. 204 without a weather service, 503 if it does not answer.</item>
/// <item>GET    /api/routes/stations: every weather station with what it measured last. 204 and 503
/// as above.</item>
/// <item>GET    /api/routes/webcams: every webcam with a place, and where its picture is seen. 204
/// and 503 as above.</item>
/// <item>POST   /api/routes/stations/{stationId}/read: has a weather station read from its source
/// now. 404 no such station, 429 too many in the last hour, whoever asked, 503 not now.</item>
/// <item>PATCH  /api/routes/{routeId}: {"name", "sport", "type"}, at least one. An empty type
/// takes it away, and so does another sport.</item>
/// <item>DELETE /api/routes/{routeId}: deletes it (204).</item>
/// </list>
/// </summary>
[Route("api/routes")]
public sealed class RoutesController(
    UserManager<IUser> userManager, RouteStore routes, RouteSegments segments, WeatherClient weather, TimeProvider clock)
    : ApiControllerBase(userManager)
{
    public const int MaxNameLength = 100;

    /// <summary>For a file without a name; shown to the person, who can change it.</summary>
    private const string DefaultName = "Percorso";

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        return error ?? Ok((await routes.ListAsync(user!.UserId, ct)).Select(ToOut));
    }

    [HttpPost]
    public async Task<IActionResult> Import([FromBody] RouteImportIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body?.Gpx is not { } text)
        {
            return Invalid("gpx is required: the text of the file");
        }
        if (Encoding.UTF8.GetByteCount(text) > GpxReader.MaxBytes)
        {
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge,
                detail: $"The file must be at most {GpxReader.MaxBytes / 1024 / 1024} MB");
        }
        if (RouteSports.Refusal(body.Sport, body.Type) is { } refusal)
        {
            return Invalid(refusal);
        }
        if (body.Name is not null && ValidName(body.Name) is null)
        {
            return InvalidName();
        }
        ImportedGpx gpx;
        try
        {
            gpx = GpxReader.Read(text);
        }
        catch (InvalidGpxException exception)
        {
            return Invalid(exception.Message);
        }
        return await AddAsync(user!.UserId, ValidName(body.Name) ?? Shortened(gpx.Name) ?? DefaultName, body.Sport!, body.Type,
            gpx.Line, drawing: null, ct);
    }

    [HttpPost("drawn")]
    public async Task<IActionResult> Draw([FromBody] RouteDrawingIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var (line, refusal) = Checked(body);
        return line is null ? refusal! : await AddAsync(user!.UserId, ValidName(body!.Name)!, body.Sport!, body.Type, line, body.Points!, ct);
    }

    [HttpPut("{routeId:long}/drawing")]
    public async Task<IActionResult> Redraw(long routeId, [FromBody] RouteDrawingIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        var (line, refusal) = Checked(body);
        if (line is null)
        {
            return refusal!;
        }
        var climb = RouteClimb.Of(line);
        return await routes.RedrawAsync(user!.UserId, routeId, ValidName(body!.Name)!, body.Sport!, body.Type is "" ? null : body.Type,
            line, climb?.Gain, climb?.Loss, body.Points!, ct) switch
        {
            null => Missing(),
            false => Problem(statusCode: StatusCodes.Status409Conflict, detail: "An imported route cannot be drawn again"),
            true => await DetailAsync(user.UserId, routeId, ct) is { } detail ? Ok(detail) : Missing(),
        };
    }

    [HttpGet("{routeId:long}/gpx")]
    public async Task<IActionResult> Download(long routeId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await routes.GetAsync(user!.UserId, routeId, ct) is not var (route, line, _))
        {
            return Missing();
        }
        // Not through the argument of File(), which writes it in the log: it is the person's name for the route
        var disposition = new ContentDispositionHeaderValue("attachment");
        disposition.SetHttpFileName(GpxWriter.FileName(route.Name));
        Response.Headers.ContentDisposition = disposition.ToString();
        return File(Encoding.UTF8.GetBytes(GpxWriter.Write(route.Name, line)), "application/gpx+xml");
    }

    [HttpGet("{routeId:long}")]
    public async Task<IActionResult> Get(long routeId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await DetailAsync(user!.UserId, routeId, ct) is { } detail ? Ok(detail) : Missing();
    }

    /// <summary>For the maps, with or without a route: nothing about the person or the map is sent.</summary>
    [HttpGet("stations")]
    public Task<IActionResult> Stations(CancellationToken ct) => ForMapsAsync(weather.StationsAsync, ct);

    /// <summary>As the stations. The pictures are not here: the browser has them from their sources.</summary>
    [HttpGet("webcams")]
    public Task<IActionResult> Webcams(CancellationToken ct) => ForMapsAsync(weather.WebcamsAsync, ct);

    private async Task<IActionResult> ForMapsAsync<T>(Func<CancellationToken, Task<T>> ask, CancellationToken ct)
    {
        var (_, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (!weather.IsConfigured)
        {
            return NoContent();
        }
        try
        {
            return Ok(await ask(ct));
        }
        catch (WeatherUnavailableException)
        {
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, detail: "The weather is not available");
        }
    }

    /// <summary>Not under a route: the station is all that is needed, and all that is sent.</summary>
    [HttpPost("stations/{stationId:int}/read")]
    public async Task<IActionResult> ReadStation(int stationId, CancellationToken ct)
    {
        var (_, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (!weather.IsConfigured)
        {
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, detail: "There is no weather service");
        }
        try
        {
            return await weather.ReadStationAsync(stationId, ct) switch
            {
                (_, { } reading) => Ok(reading),
                (HttpStatusCode.NotFound, _) => Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such station"),
                _ => Problem(statusCode: StatusCodes.Status429TooManyRequests, detail: "Too many stations were read in the last hour"),
            };
        }
        catch (WeatherUnavailableException)
        {
            return Problem(statusCode: StatusCodes.Status503ServiceUnavailable, detail: "The station cannot be read now");
        }
    }

    [HttpGet("{routeId:long}/conditions")]
    public async Task<IActionResult> Conditions(long routeId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (await routes.GetAsync(user!.UserId, routeId, ct) is not var (_, line, _))
        {
            return Missing();
        }
        return await this.ConditionsAsync(weather, line, ct);
    }

    [HttpPatch("{routeId:long}")]
    public async Task<IActionResult> Update(long routeId, [FromBody] RouteChangeIn? body, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        if (body is null or { Name: null, Sport: null, Type: null })
        {
            return Invalid("name, sport or type is required");
        }
        if (body.Sport is not null && RouteSports.Refusal(body.Sport, type: null) is { } wrongSport)
        {
            return Invalid(wrongSport);
        }
        var name = ValidName(body.Name);
        if (body.Name is not null && name is null)
        {
            return InvalidName();
        }
        var sport = body.Sport;
        if (body.Type is { Length: > 0 } type)
        {
            // Written with the sport it belongs to, or one changed meanwhile would be left with it
            sport ??= (await routes.GetAsync(user!.UserId, routeId, ct))?.Route.Sport;
            if (sport is null)
            {
                return Missing();
            }
            if (RouteSports.Refusal(sport, type) is { } wrongType)
            {
                return Invalid(wrongType);
            }
        }
        return await routes.UpdateAsync(user!.UserId, routeId, name, sport, body.Type, ct)
            && await routes.GetAsync(user.UserId, routeId, ct) is var (route, _, _)
            ? Ok(ToOut(route))
            : Missing();
    }

    [HttpDelete("{routeId:long}")]
    public async Task<IActionResult> Delete(long routeId, CancellationToken ct)
    {
        var (user, error) = await RequireAsync(admin: false);
        if (error is not null)
        {
            return error;
        }
        return await routes.RemoveAsync(user!.UserId, routeId, ct) ? NoContent() : Missing();
    }

    private async Task<RouteDetailOut?> DetailAsync(string userId, long id, CancellationToken ct)
    {
        if (await routes.GetAsync(userId, id, ct) is not var (route, line, drawing))
        {
            return null;
        }
        return new RouteDetailOut(
            ToOut(route),
            [.. line.Longitudes.Zip(line.Latitudes, (lon, lat) => new[] { lon, lat })],
            line.DistancesMeters,
            line.AltitudesMeters,
            [.. (await segments.FindAsync(userId, route.Sport, route.Type, line, ct)).Select(found => ToOut(found.Segment, found.Stretch))],
            drawing);
    }

    private async Task<IActionResult> AddAsync(
        string userId, string name, string sport, string? type, SegmentLine line, IReadOnlyList<DrawnPoint>? drawing, CancellationToken ct)
    {
        var climb = RouteClimb.Of(line);
        try
        {
            var id = await routes.AddAsync(
                userId, name, sport, type is "" ? null : type, line, climb?.Gain, climb?.Loss, drawing, clock.GetUtcNow(), ct);
            return await DetailAsync(userId, id, ct) is { } detail ? Created($"/api/routes/{id}", detail) : Missing();
        }
        catch (AccountDeletedException)
        {
            // Deleted while the route was being read: the answer every later request gets
            return Problem(statusCode: StatusCodes.Status401Unauthorized, detail: "Not signed in");
        }
    }

    /// <summary>The line of a drawing whose every part is right, or the answer that says what is not.</summary>
    private (SegmentLine? Line, IActionResult? Refusal) Checked(RouteDrawingIn? body)
    {
        if (ValidName(body?.Name) is null)
        {
            return (null, InvalidName());
        }
        var (line, refusal) = RouteDrawing.Read(body!.Points, body.Coordinates, body.AltitudesMeters);
        refusal = RouteSports.Refusal(body.Sport, body.Type) ?? refusal;
        return refusal is null ? (line, null) : (null, Invalid(refusal));
    }

    /// <summary>The name without spaces around it; null if nothing is left, it is too long or has control characters.</summary>
    private static string? ValidName(string? name) =>
        name?.Trim() is { Length: > 0 and <= MaxNameLength } valid && !valid.Any(char.IsControl) ? valid : null;

    /// <summary>The name of a file cut to the longest allowed, never in the middle of a character.</summary>
    private static string? Shortened(string? name)
    {
        if (name is null || name.Length <= MaxNameLength)
        {
            return name;
        }
        var length = char.IsHighSurrogate(name[MaxNameLength - 1]) ? MaxNameLength - 1 : MaxNameLength;
        return name[..length].TrimEnd();
    }

    private static RouteOut ToOut(StoredRoute r) =>
        new(r.Id, r.Name, r.Sport, r.Type, r.LengthMeters, r.GainMeters, r.LossMeters, r.ImportedAt);

    private static RouteSegmentOut ToOut(StoredSegment s, CoveredStretch on) =>
        new(s.Id, s.Name, s.Kind, s.LengthMeters, s.AverageGrade, s.Passes, s.BestSeconds, on.FromMeters, on.ToMeters, on.FromPoint, on.ToPoint);

    private ObjectResult Invalid(string detail) => Problem(statusCode: StatusCodes.Status422UnprocessableEntity, detail: detail);

    private ObjectResult InvalidName() => Invalid($"name must have 1 to {MaxNameLength} characters, on one line");

    private ObjectResult Missing() => Problem(statusCode: StatusCodes.Status404NotFound, detail: "No such route");
}

/// <summary>The body of POST /api/routes: <c>gpx</c> is the text of the file.</summary>
public sealed record RouteImportIn(
    [property: JsonPropertyName("gpx")] string? Gpx,
    [property: JsonPropertyName("sport")] string? Sport,
    [property: JsonPropertyName("type")] string? Type,
    [property: JsonPropertyName("name")] string? Name);

/// <summary>
/// The body of POST /api/routes/drawn and PUT /api/routes/{routeId}/drawing: <c>coordinates</c> as
/// [longitude, latitude] with the altitudes aligned, and the points placed by hand.
/// </summary>
public sealed record RouteDrawingIn(
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("sport")] string? Sport,
    [property: JsonPropertyName("type")] string? Type,
    [property: JsonPropertyName("points")] DrawnPoint[]? Points,
    [property: JsonPropertyName("coordinates")] double[][]? Coordinates,
    [property: JsonPropertyName("altitude_m")] double?[]? AltitudesMeters);

/// <summary>The body of PATCH /api/routes/{routeId}: what is null stays as it is.</summary>
public sealed record RouteChangeIn(
    [property: JsonPropertyName("name")] string? Name,
    [property: JsonPropertyName("sport")] string? Sport,
    [property: JsonPropertyName("type")] string? Type);

/// <summary>A planned route, lengths in metres; gain and loss are null when the file had no altitudes.</summary>
public record RouteOut(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("sport")] string Sport,
    [property: JsonPropertyName("type")] string? Type,
    [property: JsonPropertyName("length_m")] double LengthMeters,
    [property: JsonPropertyName("gain_m")] double? GainMeters,
    [property: JsonPropertyName("loss_m")] double? LossMeters,
    [property: JsonPropertyName("imported_at")] DateTimeOffset ImportedAt);

/// <summary>
/// A segment on a route, with the person's passes and best time on it. The stretch is
/// in metres from the start of the route, and as positions in its <c>coordinates</c>:
/// the closest points that hold it all.
/// </summary>
public sealed record RouteSegmentOut(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("length_m")] double LengthMeters,
    [property: JsonPropertyName("average_grade")] double? AverageGrade,
    [property: JsonPropertyName("passes")] int Passes,
    [property: JsonPropertyName("best_s")] double? BestSeconds,
    [property: JsonPropertyName("from_m")] double FromMeters,
    [property: JsonPropertyName("to_m")] double ToMeters,
    [property: JsonPropertyName("from")] int From,
    [property: JsonPropertyName("to")] int To);

/// <summary>
/// A route with its line, <c>coordinates</c> as [longitude, latitude] with distance and
/// altitude aligned, the segments on it in the order met, and the points it was drawn with,
/// null for an imported route.
/// </summary>
public sealed record RouteDetailOut : RouteOut
{
    public RouteDetailOut(RouteOut route, double[][] coordinates, double[] distancesMeters, double?[] altitudesMeters, RouteSegmentOut[] segments,
        DrawnPoint[]? drawing)
        : base(route) =>
        (Coordinates, DistancesMeters, AltitudesMeters, Segments, Drawing) = (coordinates, distancesMeters, altitudesMeters, segments, drawing);

    [JsonPropertyName("coordinates")] public double[][] Coordinates { get; }
    [JsonPropertyName("distance_m")] public double[] DistancesMeters { get; }
    [JsonPropertyName("altitude_m")] public double?[] AltitudesMeters { get; }
    [JsonPropertyName("segments")] public RouteSegmentOut[] Segments { get; }
    [JsonPropertyName("drawing")] public DrawnPoint[]? Drawing { get; }
}
