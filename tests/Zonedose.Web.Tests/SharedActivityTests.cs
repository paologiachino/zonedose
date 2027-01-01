using System.Reflection;
using System.Text.Json;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Sharing;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Web.Tests;

/// <summary>What other people see of a public activity: no health data, no first and last 200 m (decision 0004).</summary>
public sealed class SharedActivityTests
{
    /// <summary>Metres in one degree of latitude on the sphere the privacy zone is measured on.</summary>
    private const double MetresPerDegree = 6_371_000 * Math.PI / 180;

    private static readonly DateTimeOffset Start = new(2026, 10, 5, 7, 0, 0, TimeSpan.Zero);

    // Hidden values, each distinct from every shown value, so finding one in the output is a leak
    private static StoredActivity Activity() => new(
        42, "Synthetic ride", "road_biking", Start, 3600, 1000, 120,
        AverageHeartRate: 151.5, MaxHeartRate: 182.5, Calories: 777.5,
        StartLatitude: 45.0123, StartLongitude: 7.6543, HasTrack: true, Visibility: "public");

    private static GarminActivityDetails Details() => GarminActivityDetails.From(JsonDocument.Parse("""
        {
          "movingDuration": 3500, "elapsedDuration": 3600, "elevationLoss": 118,
          "minElevation": 123.5, "maxElevation": 321.5,
          "averageSpeed": 7.25, "maxSpeed": 14.75, "avgGradeAdjustedSpeed": 7.5,
          "averageBikingCadenceInRevPerMinute": 86, "maxBikingCadenceInRevPerMinute": 110,
          "avgPower": 210, "maxPower": 640, "normPower": 225,
          "trainingStressScore": 88.5, "intensityFactor": 0.915,
          "aerobicTrainingEffect": 3.7, "anaerobicTrainingEffect": 1.7, "trainingEffectLabel": "TEMPO",
          "activityTrainingLoad": 144.5, "vO2MaxValue": 55.5,
          "avgRespirationRate": 33.5, "differenceBodyBattery": -17.5,
          "hrTimeInZone_1": 61.5, "hrTimeInZone_2": 62.5, "hrTimeInZone_3": 63.5, "hrTimeInZone_4": 64.5, "hrTimeInZone_5": 65.5,
          "powerTimeInZone_1": 600, "powerTimeInZone_2": 900,
          "maxAvgPower_60": 400, "maxAvgPower_300": 300
        }
        """).RootElement);

    private static readonly double[] Hidden =
        [151.5, 182.5, 777.5, 45.0123, 7.6543, 123.5, 321.5, 88.5, 0.915, 3.7, 1.7, 144.5, 55.5, 33.5, -17.5, 61.5, 62.5, 63.5, 64.5, 65.5, 199];

    /// <summary>A track heading due north, <paramref name="count"/> points <paramref name="spacing"/> metres apart.</summary>
    private static StoredTrack Track(int count, double spacing = 10, bool withDistances = true) => new(
        42, Start,
        [.. Enumerable.Repeat(7.68, count)],
        [.. Enumerable.Range(0, count).Select(i => 45.07 + i * spacing / MetresPerDegree)],
        [.. Enumerable.Range(0, count).Select(i => i * 5.0)],
        [.. Enumerable.Range(0, count).Select(i => (double?)(240 + i))],
        [.. Enumerable.Repeat((int?)199, count)],
        [.. Enumerable.Range(0, count).Select(i => withDistances ? (double?)(i * spacing) : null)],
        [.. Enumerable.Repeat((double?)2.0, count)],
        [.. Enumerable.Repeat((int?)300, count)],
        [.. Enumerable.Repeat((double?)85.0, count)]);

    private static string[] PropertiesOf<T>() =>
        [.. typeof(T).GetProperties(BindingFlags.Public | BindingFlags.Instance).Select(p => p.Name).Order()];

    private static IEnumerable<double> Numbers(JsonElement e) => e.ValueKind switch
    {
        JsonValueKind.Number => [e.GetDouble()],
        JsonValueKind.Object => e.EnumerateObject().SelectMany(p => Numbers(p.Value)),
        JsonValueKind.Array => e.EnumerateArray().SelectMany(Numbers),
        _ => [],
    };

    private static double Haversine(double lat1, double lon1, double lat2, double lon2)
    {
        static double Rad(double d) => d * Math.PI / 180;
        var h = Math.Pow(Math.Sin(Rad(lat2 - lat1) / 2), 2)
            + Math.Cos(Rad(lat1)) * Math.Cos(Rad(lat2)) * Math.Pow(Math.Sin(Rad(lon2 - lon1) / 2), 2);
        return 2 * 6_371_000 * Math.Asin(Math.Sqrt(h));
    }

    [Fact]
    public void Only_the_shown_fields_exist()
    {
        Assert.Equal(
            new[]
            {
                "Id", "Name", "TypeKey", "Sport", "StartTime", "DurationSeconds", "DistanceMeters", "ElevationGainMeters",
                "MovingDurationSeconds", "ElapsedDurationSeconds", "ElevationLossMeters", "AverageSpeed", "MaxSpeed",
                "AverageGradeAdjustedSpeed", "AverageRunCadence", "MaxRunCadence", "AverageBikeCadence", "MaxBikeCadence",
                "AverageStrideLengthCm", "AverageGroundContactMs", "AverageVerticalOscillationCm", "AverageVerticalRatio",
                "AveragePower", "MaxPower", "NormalizedPower", "PowerCurve", "PowerZonesSeconds", "Track",
            }.Order(),
            PropertiesOf<SharedActivity>());
        Assert.Equal(
            new[]
            {
                "StartedAt", "Longitudes", "Latitudes", "Seconds", "AltitudesMeters", "DistancesMeters",
                "SpeedsMetersPerSecond", "PowersWatts", "CadencesRpm",
            }.Order(),
            PropertiesOf<SharedTrack>());
    }

    [Fact]
    public void No_health_or_location_value_leaks()
    {
        var shared = SharedActivity.From(Activity(), Details(), Track(101));

        var numbers = Numbers(JsonSerializer.SerializeToElement(shared, JsonSerializerOptions.Web)).ToHashSet();

        Assert.NotNull(shared.Track);
        Assert.All(Hidden, value => Assert.DoesNotContain(value, numbers));
    }

    [Fact]
    public void The_first_and_last_200_metres_are_cut()
    {
        var track = SharedActivity.From(Activity(), Details(), Track(101)).Track!;

        Assert.Equal([.. Enumerable.Range(20, 61).Select(i => (double?)(i * 10.0))], track.DistancesMeters);
        Assert.Equal([.. Enumerable.Range(20, 61).Select(i => i * 5.0)], track.Seconds);
        Assert.Equal([.. Enumerable.Range(20, 61).Select(i => (double?)(240 + i))], track.AltitudesMeters);
        Assert.All(new[] { track.Longitudes.Length, track.Latitudes.Length, track.SpeedsMetersPerSecond.Length,
            track.PowersWatts.Length, track.CadencesRpm.Length }, n => Assert.Equal(61, n));
        Assert.Equal(Start, track.StartedAt);
    }

    [Fact]
    public void Without_distances_the_zone_is_cut_by_geometry()
    {
        var input = Track(101, withDistances: false);

        var track = SharedActivity.From(Activity(), Details(), input).Track!;

        Assert.True(track.Latitudes.Length > 2);
        Assert.True(Haversine(input.Latitudes[0], input.Longitudes[0], track.Latitudes[0], track.Longitudes[0]) >= 200);
        Assert.True(Haversine(input.Latitudes[^1], input.Longitudes[^1], track.Latitudes[^1], track.Longitudes[^1]) >= 200);
    }

    [Fact]
    public void A_track_under_400_metres_is_not_shared()
    {
        Assert.Null(SharedActivity.From(Activity(), Details(), Track(30)).Track);
        Assert.Null(SharedActivity.From(Activity(), Details(), null).Track);
    }

    [Fact]
    public void Shown_figures_are_copied()
    {
        var shared = SharedActivity.From(Activity(), Details(), null);

        Assert.Equal(42, shared.Id);
        Assert.Equal("Synthetic ride", shared.Name);
        Assert.Equal("cycling", shared.Sport);
        Assert.Equal(1000, shared.DistanceMeters);
        Assert.Equal(225, shared.NormalizedPower);
        Assert.Equal(new Dictionary<int, double> { [60] = 400, [300] = 300 }, shared.PowerCurve);
        Assert.Equal([600, 900, null, null, null, null, null], shared.PowerZonesSeconds);
    }
}
