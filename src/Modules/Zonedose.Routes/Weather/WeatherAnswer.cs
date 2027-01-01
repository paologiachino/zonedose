using System.Text.Json.Serialization;

namespace Zonedose.Routes.Weather;

/// <summary>
/// The answer of meteo-vda (its /api/v1/openapi.json), given to the page with the same
/// names. Null is "no data", never zero. Lengths in metres, except the distance.
/// </summary>
public sealed record WeatherAnswer(
    [property: JsonPropertyName("source")] WeatherSource Source,
    [property: JsonPropertyName("points")] IReadOnlyList<PlaceConditions> Points,
    [property: JsonPropertyName("can_read_stations")] bool CanReadStations = false);

/// <summary>When a station was last read from the source; not now, if it was less than an hour ago.</summary>
public sealed record StationReading(
    [property: JsonPropertyName("read")] bool Read,
    [property: JsonPropertyName("read_at")] DateTimeOffset ReadAt);

/// <summary>Whose data they are: the licence asks to say it.</summary>
public sealed record WeatherSource(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("url")] string Url,
    [property: JsonPropertyName("licence")] string Licence,
    [property: JsonPropertyName("note")] string Note);

public sealed record PlaceConditions(
    [property: JsonPropertyName("current")] CurrentConditions Current,
    [property: JsonPropertyName("last_24_hours")] PeriodConditions Last24Hours,
    [property: JsonPropertyName("last_72_hours")] PeriodConditions Last72Hours);

public sealed record CurrentConditions(
    [property: JsonPropertyName("temperature")] CurrentValue? Temperature,
    [property: JsonPropertyName("humidity")] CurrentValue? Humidity,
    [property: JsonPropertyName("snow_depth")] CurrentValue? SnowDepth,
    [property: JsonPropertyName("wind_speed")] CurrentValue? WindSpeed,
    [property: JsonPropertyName("wind_direction")] CurrentValue? WindDirection,
    [property: JsonPropertyName("precipitation")] CurrentValue? Precipitation);

public sealed record PeriodConditions(
    [property: JsonPropertyName("temperature")] PeriodRange? Temperature,
    [property: JsonPropertyName("precipitation")] PeriodTotal? Precipitation,
    [property: JsonPropertyName("snow_depth_change")] PeriodChange? SnowDepthChange);

/// <summary>The position is null when the service is older than its position in the answer.</summary>
public sealed record WeatherStation(
    [property: JsonPropertyName("id")] int Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("elevation_m")] double? ElevationMeters,
    [property: JsonPropertyName("latitude")] double? Latitude = null,
    [property: JsonPropertyName("longitude")] double? Longitude = null);

/// <summary>Where a value was measured. The difference is the station's elevation less the place's.</summary>
public abstract record Measured(
    [property: JsonPropertyName("unit")] string Unit,
    [property: JsonPropertyName("station")] WeatherStation Station,
    [property: JsonPropertyName("distance_km")] double DistanceKilometers,
    [property: JsonPropertyName("elevation_difference_m")] double? ElevationDifferenceMeters);

public sealed record CurrentValue(
    [property: JsonPropertyName("value")] double Value,
    [property: JsonPropertyName("measured_at")] DateTimeOffset MeasuredAt,
    string Unit, WeatherStation Station, double DistanceKilometers, double? ElevationDifferenceMeters)
    : Measured(Unit, Station, DistanceKilometers, ElevationDifferenceMeters);

/// <summary>Over a period, from its first measured hour to its last, which can be well before now.</summary>
public abstract record MeasuredPeriod(
    [property: JsonPropertyName("first_measured_at")] DateTimeOffset FirstMeasuredAt,
    [property: JsonPropertyName("last_measured_at")] DateTimeOffset LastMeasuredAt,
    string Unit, WeatherStation Station, double DistanceKilometers, double? ElevationDifferenceMeters)
    : Measured(Unit, Station, DistanceKilometers, ElevationDifferenceMeters);

public sealed record PeriodRange(
    [property: JsonPropertyName("min")] double Min,
    [property: JsonPropertyName("max")] double Max,
    [property: JsonPropertyName("hours")] int Hours,
    DateTimeOffset FirstMeasuredAt, DateTimeOffset LastMeasuredAt,
    string Unit, WeatherStation Station, double DistanceKilometers, double? ElevationDifferenceMeters)
    : MeasuredPeriod(FirstMeasuredAt, LastMeasuredAt, Unit, Station, DistanceKilometers, ElevationDifferenceMeters);

public sealed record PeriodTotal(
    [property: JsonPropertyName("total")] double Total,
    [property: JsonPropertyName("hours")] int Hours,
    DateTimeOffset FirstMeasuredAt, DateTimeOffset LastMeasuredAt,
    string Unit, WeatherStation Station, double DistanceKilometers, double? ElevationDifferenceMeters)
    : MeasuredPeriod(FirstMeasuredAt, LastMeasuredAt, Unit, Station, DistanceKilometers, ElevationDifferenceMeters);

public sealed record PeriodChange(
    [property: JsonPropertyName("value")] double Value,
    DateTimeOffset FirstMeasuredAt, DateTimeOffset LastMeasuredAt,
    string Unit, WeatherStation Station, double DistanceKilometers, double? ElevationDifferenceMeters)
    : MeasuredPeriod(FirstMeasuredAt, LastMeasuredAt, Unit, Station, DistanceKilometers, ElevationDifferenceMeters);
