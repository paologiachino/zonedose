namespace Zonedose.Garmin.Api;

/// <summary>Where the Garmin Connect Personal API is, and how to reach it.</summary>
public sealed class GarminOptions
{
    /// <summary>The global server; Garmin also has a China server (connectapi.garmin.cn).</summary>
    public Uri BaseAddress { get; set; } = new("https://personal.connectapi.garmin.com/");

    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>
    /// Whether the hourly sync runs. Tests turn it off and run it themselves, so
    /// it never fires in the middle of another test.
    /// </summary>
    public bool ScheduledSync { get; set; } = true;

    /// <summary>Replaces the network: tests put a fake Garmin here, so no test ever calls Garmin.</summary>
    public HttpMessageHandler? Handler { get; set; }
}
