using System.Text.Json.Serialization;

namespace Zonedose.Routes.Weather;

/// <summary>meteo-vda's /api/v1/stations: where each active station is. The rest of it is not read.</summary>
public sealed record StationsAnswer(
    [property: JsonPropertyName("source")] WeatherSource Source,
    [property: JsonPropertyName("stations")] IReadOnlyList<WeatherStation> Stations);

/// <summary>meteo-vda's /api/v1/stations/latest: what each active station measured last.</summary>
public sealed record LatestAnswer(
    [property: JsonPropertyName("stations")] IReadOnlyList<StationLatest> Stations,
    [property: JsonPropertyName("can_read_stations")] bool CanReadStations = false);

/// <param name="LargestSnowStep">In centimetres, between two hours in a row: over 10 the sensor is to be doubted.</param>
public sealed record StationLatest(
    [property: JsonPropertyName("id")] int Id,
    [property: JsonPropertyName("values")] IReadOnlyList<LatestValue> Values,
    [property: JsonPropertyName("precipitation_24_hours")] LatestTotal? Precipitation24Hours = null,
    [property: JsonPropertyName("snow_change_24_hours")] double? SnowChange24Hours = null,
    [property: JsonPropertyName("snow_change_72_hours")] double? SnowChange72Hours = null,
    [property: JsonPropertyName("snow_largest_step_72_hours")] double? LargestSnowStep = null);

public sealed record LatestValue(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("value")] double Value,
    [property: JsonPropertyName("at")] DateTimeOffset At);

/// <summary>Of the hours measured, which can be fewer than those of the period.</summary>
public sealed record LatestTotal(
    [property: JsonPropertyName("total")] double Total,
    [property: JsonPropertyName("hours")] int Hours);

/// <summary>Every station with a place and something measured, for the maps.</summary>
/// <param name="SiteUrl">The service's website, ending with a slash; null without one.</param>
public sealed record StationsOut(
    [property: JsonPropertyName("can_read_stations")] bool CanReadStations,
    [property: JsonPropertyName("site_url")] string? SiteUrl,
    [property: JsonPropertyName("source")] WeatherSource Source,
    [property: JsonPropertyName("stations")] StationOut[] Stations)
{
    private const double DoubtfulSnowStep = 10;

    public static StationsOut Of(StationsAnswer stations, LatestAnswer latest, Uri? site)
    {
        var measured = latest.Stations.ToLookup(s => s.Id);
        return new(latest.CanReadStations, site?.ToString(), stations.Source, [.. stations.Stations.Select(OnMap).OfType<StationOut>()]);

        StationOut? OnMap(WeatherStation station)
        {
            if (station is not { Latitude: { } latitude, Longitude: { } longitude }
                || measured[station.Id].FirstOrDefault() is not { Values.Count: > 0 } last)
            {
                return null;
            }
            var doubtful = last.LargestSnowStep > DoubtfulSnowStep;
            return new StationOut(
                station.Id, station.Name, station.ElevationMeters, latitude, longitude, last.Values, last.Precipitation24Hours,
                doubtful ? null : last.SnowChange24Hours, doubtful ? null : last.SnowChange72Hours);
        }
    }
}

/// <summary>Null is "no data", never zero.</summary>
public sealed record StationOut(
    [property: JsonPropertyName("id")] int Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("elevation_m")] double? ElevationMeters,
    [property: JsonPropertyName("latitude")] double Latitude,
    [property: JsonPropertyName("longitude")] double Longitude,
    [property: JsonPropertyName("values")] IReadOnlyList<LatestValue> Values,
    [property: JsonPropertyName("precipitation_24_hours")] LatestTotal? Precipitation24Hours,
    [property: JsonPropertyName("snow_change_24_hours")] double? SnowChange24Hours,
    [property: JsonPropertyName("snow_change_72_hours")] double? SnowChange72Hours);
