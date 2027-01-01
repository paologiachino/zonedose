using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;

namespace Zonedose.Web.Tests;

/// <summary>The weather service (meteo-vda), as seen by the application: made-up values, no network.</summary>
public sealed class FakeWeather : HttpMessageHandler
{
    public static readonly Uri Address = new("http://weather.test/");

    public sealed record Received(string Method, string Url, string Body, string[] Headers);

    public ConcurrentQueue<Received> Requests { get; } = new();

    /// <summary>What it answers to the next requests; null for the usual answer.</summary>
    public Func<CancellationToken, Task<HttpResponseMessage>>? Answer { get; set; }

    /// <summary>One value at every point, whose snow depth is its position in the question; the rest is "no data".</summary>
    public static string Conditions(int points) => JsonSerializer.Serialize(new
    {
        can_read_stations = true,
        source = new { name = "Synthetic source", url = "https://source.test/", licence = "CC BY 4.0", note = "Not validated." },
        points = Enumerable.Range(0, points).Select(i => new Dictionary<string, object?>
        {
            ["current"] = new
            {
                temperature = (object?)null,
                humidity = (object?)null,
                snow_depth = new
                {
                    value = (double)i,
                    unit = "cm",
                    measured_at = "2026-12-24T14:00:00+00:00",
                    station = new { id = 7, name = "Synthetic station", elevation_m = 620.0, latitude = 45.61, longitude = 7.32 },
                    distance_km = 2.1,
                    elevation_difference_m = 20.0,
                },
                wind_speed = (object?)null,
                wind_direction = (object?)null,
                precipitation = (object?)null,
            },
            ["last_24_hours"] = Period(),
            ["last_72_hours"] = Period(),
        }),
    });

    /// <summary>1 measured everything, 2 is nowhere, 3 measured nothing, 4 has a snow sensor to doubt.</summary>
    public const string Stations = """
        {"source":{"name":"Synthetic source","url":"https://source.test/","licence":"CC BY 4.0","note":"Not validated."},"stations":[
        {"id":1,"name":"High station","network":"x","municipality":null,"latitude":45.61,"longitude":7.32,"elevation_m":1850,"parameters":[]},
        {"id":2,"name":"Lost station","network":"x","municipality":null,"latitude":null,"longitude":null,"elevation_m":null,"parameters":[]},
        {"id":3,"name":"Silent station","network":"x","municipality":null,"latitude":45.7,"longitude":7.4,"elevation_m":600,"parameters":[]},
        {"id":4,"name":"Doubtful station","network":"x","municipality":null,"latitude":45.8,"longitude":7.5,"elevation_m":null,"parameters":[]}]}
        """;

    public const string Latest = """
        {"source":{"name":"Synthetic source","url":"https://source.test/","licence":"CC BY 4.0","note":"Not validated."},"stations":[
        {"id":1,"values":[{"name":"temperature","unit":"°C","value":-3.5,"at":"2026-12-24T14:00:00+00:00"}],"precipitation_24_hours":{"total":0,"unit":"mm","hours":20},"snow_change_24_hours":4,"snow_change_72_hours":null,"snow_largest_step_72_hours":2},
        {"id":2,"values":[{"name":"temperature","unit":"°C","value":1,"at":"2026-12-24T14:00:00+00:00"}],"precipitation_24_hours":null,"snow_change_24_hours":null,"snow_change_72_hours":null,"snow_largest_step_72_hours":null},
        {"id":3,"values":[],"precipitation_24_hours":null,"snow_change_24_hours":null,"snow_change_72_hours":null,"snow_largest_step_72_hours":null},
        {"id":4,"values":[{"name":"snow_depth","unit":"cm","value":80,"at":"2026-12-24T14:00:00+00:00"}],"precipitation_24_hours":null,"snow_change_24_hours":60,"snow_change_72_hours":61,"snow_largest_step_72_hours":55}]}
        """;

    /// <summary>A photo, a view for an iframe, and one that is nowhere.</summary>
    public const string Webcams = """
        {"webcams":[
        {"id":"photo","name":"Photo webcam","source":"Synthetic photos","page_url":"https://photos.test/","image_url":"https://photos.test/1.jpg","embed_url":null,"latitude":45.61,"longitude":7.32,"elevation_m":1730},
        {"id":"lost","name":"Lost webcam","source":"Synthetic photos","page_url":"https://photos.test/","image_url":"https://photos.test/2.jpg","embed_url":null,"latitude":null,"longitude":null,"elevation_m":null},
        {"id":"view","name":"View webcam","source":"Synthetic views","page_url":"https://views.test/","image_url":null,"embed_url":"https://views.test/?share=1","latitude":45.8,"longitude":7.5,"elevation_m":null}]}
        """;

    public static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
        Requests.Enqueue(new Received(request.Method.Method, request.RequestUri!.ToString(), body, [.. request.Headers.Select(h => h.Key)]));
        if (Answer is not null)
        {
            return await Answer(cancellationToken);
        }
        if (request.RequestUri.AbsolutePath.EndsWith("/read", StringComparison.Ordinal))
        {
            return Json("""{"read":true,"read_at":"2026-12-24T14:20:00+00:00"}""");
        }
        if (request.RequestUri.AbsolutePath.EndsWith("/webcams", StringComparison.Ordinal))
        {
            return Json(Webcams);
        }
        if (request.Method == HttpMethod.Get)
        {
            return Json(request.RequestUri.AbsolutePath.EndsWith("/latest", StringComparison.Ordinal) ? Latest : Stations);
        }
        using var question = JsonDocument.Parse(body);
        return Json(Conditions(question.RootElement.GetProperty("points").GetArrayLength()));
    }

    private static object Period() => new
    {
        temperature = (object?)null,
        precipitation = new
        {
            total = 0.0,
            unit = "mm",
            hours = 24,
            first_measured_at = "2026-12-23T15:00:00+00:00",
            last_measured_at = "2026-12-24T14:00:00+00:00",
            station = new { id = 7, name = "Synthetic station", elevation_m = (double?)null },
            distance_km = 2.1,
            elevation_difference_m = (double?)null,
        },
        snow_depth_change = (object?)null,
    };
}
