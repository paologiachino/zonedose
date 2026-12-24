namespace Zonedose.Garmin.Tracks;

/// <summary>How far along a track each of its points is.</summary>
public static class TrackDistance
{
    public const double EarthRadiusMeters = 6_371_000;

    /// <summary>
    /// Metres from the start at each point: the watch's distance when it recorded
    /// one at every point (it does not grow with GPS noise during a stop),
    /// otherwise the great-circle distance between consecutive points.
    /// </summary>
    public static double[] Along(StoredTrack track)
    {
        if (track.DistancesMeters.Length > 0 && track.DistancesMeters.All(d => d is not null))
        {
            return [.. track.DistancesMeters.Select(d => d!.Value)];
        }
        return Along(track.Latitudes, track.Longitudes);
    }

    /// <summary>Metres from the start at each point, by the great-circle distance between consecutive points.</summary>
    public static double[] Along(double[] latitudes, double[] longitudes)
    {
        var along = new double[latitudes.Length];
        for (var i = 1; i < along.Length; i++)
        {
            along[i] = along[i - 1] + Haversine(latitudes[i - 1], longitudes[i - 1], latitudes[i], longitudes[i]);
        }
        return along;
    }

    private static double Haversine(double lat1, double lon1, double lat2, double lon2)
    {
        static double Radians(double degrees) => degrees * Math.PI / 180;
        var h = Math.Pow(Math.Sin(Radians(lat2 - lat1) / 2), 2)
            + Math.Cos(Radians(lat1)) * Math.Cos(Radians(lat2)) * Math.Pow(Math.Sin(Radians(lon2 - lon1) / 2), 2);
        return 2 * EarthRadiusMeters * Math.Asin(Math.Sqrt(h));
    }
}
