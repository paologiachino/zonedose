using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Zonedose.Garmin.Segments;

namespace Zonedose.Routes.Weather;

/// <summary>The same answer for every line a person can ask the weather of.</summary>
public static class WeatherResults
{
    /// <summary>200 with the conditions, 204 without a weather service, 503 if it does not answer.</summary>
    public static async Task<IActionResult> ConditionsAsync(
        this ControllerBase controller, WeatherClient weather, SegmentLine line, CancellationToken ct)
    {
        if (!weather.IsConfigured)
        {
            return controller.NoContent();
        }
        var places = RoutePlaces.Of(line);
        try
        {
            var answer = await weather.ConditionsAsync(places, ct);
            return controller.Ok(new ConditionsOut(answer.CanReadStations, weather.Site?.ToString(), answer.Source,
                [.. places.Zip(answer.Points, (place, near) => new PlaceConditionsOut(
                    place.Roles, place.FromStartMeters, place.ElevationMeters, near.Current, near.Last24Hours, near.Last72Hours))]));
        }
        catch (WeatherUnavailableException)
        {
            return controller.Problem(statusCode: StatusCodes.Status503ServiceUnavailable, detail: "The weather is not available");
        }
    }
}

/// <summary>The weather measured near a line, with whose data they are.</summary>
/// <param name="SiteUrl">The service's website, ending with a slash; null without one.</param>
public sealed record ConditionsOut(
    [property: JsonPropertyName("can_read_stations")] bool CanReadStations,
    [property: JsonPropertyName("site_url")] string? SiteUrl,
    [property: JsonPropertyName("source")] WeatherSource Source,
    [property: JsonPropertyName("points")] PlaceConditionsOut[] Points);

/// <summary>
/// A place of the line, in the order met, and what was measured near it. Its roles are
/// <c>start</c>, <c>highest</c>, <c>finish</c>: more than one when they are close.
/// </summary>
public sealed record PlaceConditionsOut(
    [property: JsonPropertyName("roles")] IReadOnlyList<string> Roles,
    [property: JsonPropertyName("from_start_m")] double FromStartMeters,
    [property: JsonPropertyName("elevation_m")] double? ElevationMeters,
    [property: JsonPropertyName("current")] CurrentConditions Current,
    [property: JsonPropertyName("last_24_hours")] PeriodConditions Last24Hours,
    [property: JsonPropertyName("last_72_hours")] PeriodConditions Last72Hours);
