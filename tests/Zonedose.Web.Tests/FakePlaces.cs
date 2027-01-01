using System.Collections.Concurrent;
using System.Net;
using System.Text;

namespace Zonedose.Web.Tests;

/// <summary>The server of the OpenStreetMap places (Overpass), as seen by the application: made-up places, no network.</summary>
public sealed class FakePlaces : HttpMessageHandler
{
    public static readonly Uri Address = new("http://places.test/api/");

    public sealed record Received(string Method, string Url, string Body, IReadOnlyDictionary<string, string> Headers);

    public ConcurrentQueue<Received> Requests { get; } = new();

    /// <summary>What it answers to the next requests.</summary>
    public Func<HttpResponseMessage> Answer { get; set; } = () => Text("""{"elements":[]}""");

    public static HttpResponseMessage Text(string body, HttpStatusCode status = HttpStatusCode.OK, string type = "application/json") =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, type) };

    /// <summary>An answer with these elements, each written as JSON.</summary>
    public static HttpResponseMessage Elements(params string[] elements) => Text($$"""{"version":0.6,"elements":[{{string.Join(',', elements)}}]}""");

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
        Requests.Enqueue(new Received(request.Method.Method, request.RequestUri!.ToString(),
            Uri.UnescapeDataString(body.Replace('+', ' ')), request.Headers.ToDictionary(h => h.Key, h => string.Join(' ', h.Value))));
        return Answer();
    }
}
