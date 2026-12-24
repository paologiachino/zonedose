using Zonedose.Garmin.Segments;

namespace Zonedose.Routes;

/// <summary>The sports a route can have. The person chooses: the file does not say it reliably.</summary>
public static class RouteSports
{
    /// <summary>Any sport without segments.</summary>
    public const string Other = "other";

    public static readonly string[] All = [.. SegmentSports.All, Other];
}
