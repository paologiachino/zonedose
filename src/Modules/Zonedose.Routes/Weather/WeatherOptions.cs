namespace Zonedose.Routes.Weather;

/// <summary>
/// Where the weather service (meteo-vda) is, from the tenant configuration, filled by
/// the host from ZONEDOSE_WEATHER_URL and ZONEDOSE_WEATHER_SITE_URL.
/// </summary>
public sealed class WeatherOptions
{
    public const string Section = "Zonedose:Routes:Weather";

    /// <summary>Ends with a slash. Null: this installation has no weather.</summary>
    public Uri? Address { get; set; }

    /// <summary>The service's website, as a browser reaches it. Ends with a slash. Null: no links to it.</summary>
    public Uri? Site { get; set; }

    /// <summary>A person is waiting: one try, and not for long.</summary>
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(8);

    /// <summary>To read a station, the service asks its source, at most for 45 seconds.</summary>
    public TimeSpan ReadingTimeout { get; set; } = TimeSpan.FromSeconds(50);

    /// <summary>Replaces the network: tests put a fake service here.</summary>
    public HttpMessageHandler? Handler { get; set; }
}
