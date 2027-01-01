namespace Zonedose.Routes.Planning;

/// <summary>
/// Where the routing engine (BRouter) is, from the tenant configuration, filled by the
/// host from ZONEDOSE_ROUTING_URL.
/// </summary>
public sealed class RoutingOptions
{
    public const string Section = "Zonedose:Routes:Routing";

    /// <summary>Ends with a slash. Null: this installation has no engine, and no route can be drawn.</summary>
    public Uri? Address { get; set; }

    /// <summary>A person is waiting; the longest legs take a few seconds.</summary>
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(15);

    /// <summary>Replaces the network: tests put a fake engine here.</summary>
    public HttpMessageHandler? Handler { get; set; }
}
