using System.Collections.Concurrent;
using System.Net;
using System.Text;

namespace Zonedose.Web.Tests;

/// <summary>The routing engine (BRouter), as seen by the application: a made-up way, no network.</summary>
public sealed class FakeRouting : HttpMessageHandler
{
    public static readonly Uri Address = new("http://routing.test/");

    /// <summary>A way of three points, the last without an altitude (BRouter's -8192).</summary>
    public const string Way = """
        {"type":"FeatureCollection","features":[{"type":"Feature",
         "properties":{"creator":"Synthetic","track-length":"5600","messages":[["Longitude","Latitude"]]},
         "geometry":{"type":"LineString","coordinates":[[7.32,45.737,581.25],[7.317,45.71,900],[7.314,45.687,-8192]]}}]}
        """;

    public sealed record Received(string Method, string Url, string Body, string[] Headers);

    public ConcurrentQueue<Received> Requests { get; } = new();

    /// <summary>What it answers to the next requests; null for the usual way.</summary>
    public Func<CancellationToken, Task<HttpResponseMessage>>? Answer { get; set; }

    public static HttpResponseMessage Text(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/vnd.geo+json") };

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
        Requests.Enqueue(new Received(
            request.Method.Method, request.RequestUri!.ToString(), Uri.UnescapeDataString(body), [.. request.Headers.Select(h => h.Key)]));
        return Answer is null ? Text(Way) : await Answer(cancellationToken);
    }
}
