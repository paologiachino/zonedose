namespace Zonedose.Places.OpenStreetMap;

/// <summary>
/// Where the places of OpenStreetMap are asked for (an Overpass server), from the tenant
/// configuration, filled by the host from ZONEDOSE_PLACES_URL.
/// </summary>
public sealed class PlacesOptions
{
    public const string Section = "Zonedose:Places";

    /// <summary>Ends with a slash. Null: this installation keeps no copy, and people see their own places only.</summary>
    public Uri? Address { get; set; }

    /// <summary>Nobody is waiting, and the server queues those who ask.</summary>
    public TimeSpan Timeout { get; set; } = TimeSpan.FromMinutes(3);

    /// <summary>Whether the background task renews the copy; tests do it themselves.</summary>
    public bool Scheduled { get; set; } = true;

    /// <summary>Replaces the network: tests put a fake server here.</summary>
    public HttpMessageHandler? Handler { get; set; }
}
