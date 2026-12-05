namespace Zonedose.Garmin.Api;

/// <summary>Where the Garmin Connect Personal API is, and how to reach it.</summary>
public sealed class GarminOptions
{
    /// <summary>The global server; Garmin also has a China server (connectapi.garmin.cn).</summary>
    public Uri BaseAddress { get; set; } = new("https://personal.connectapi.garmin.com/");

    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>Replaces the network: tests put a fake Garmin here, so no test ever calls Garmin.</summary>
    public HttpMessageHandler? Handler { get; set; }
}
