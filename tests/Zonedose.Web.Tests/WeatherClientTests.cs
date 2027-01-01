using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Zonedose.Routes.Weather;

namespace Zonedose.Web.Tests;

/// <summary>
/// The real connection of the weather client, against a server on this machine: the places
/// go to the configured address only, with nothing beside them. In the collection of the
/// application, since it changes the proxy of the whole process.
/// </summary>
[Collection(OrchardCollection.Name)]
public sealed class WeatherClientTests : IAsyncLifetime
{
    private static readonly RoutePlace Place = new([RoutePlaces.Start], 45.5, 7.25, 600, 0);

    private readonly ConcurrentQueue<(string Path, string[] Headers)> _received = new();
    private readonly IWebProxy _proxy = HttpClient.DefaultProxy;
    private WebApplication _server = null!;
    private bool _redirect;

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        _server = builder.Build();
        _server.Run(async context =>
        {
            _received.Enqueue((context.Request.Path, [.. context.Request.Headers.Keys]));
            context.Response.Cookies.Append("tracking", "1");
            if (_redirect)
            {
                context.Response.StatusCode = StatusCodes.Status307TemporaryRedirect;
                context.Response.Headers.Location = "/elsewhere";
                return;
            }
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync(FakeWeather.Conditions(1));
        });
        await _server.StartAsync(Token);
        // Nothing listens there: a client that used it would fail
        HttpClient.DefaultProxy = new WebProxy("http://127.0.0.1:9") { BypassProxyOnLocal = false };
    }

    public async ValueTask DisposeAsync()
    {
        HttpClient.DefaultProxy = _proxy;
        await _server.DisposeAsync();
    }

    private WeatherClient Client() => new(
        Options.Create(new WeatherOptions
        {
            Address = new Uri(_server.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First() + "/"),
        }),
        NullLogger<WeatherClient>.Instance);

    [Fact]
    public async Task Nothing_goes_with_the_places()
    {
        using var activity = new Activity("a request of a person").Start();
        using var client = Client();

        await client.ConditionsAsync([Place], Token);
        await client.ConditionsAsync([Place], Token);

        Assert.Equal(2, _received.Count);
        Assert.All(_received, r => Assert.Empty(r.Headers.Except(["Accept", "Content-Type", "Host", "Content-Length", "Transfer-Encoding"])));
    }

    [Fact]
    public async Task The_places_do_not_follow_a_redirect()
    {
        _redirect = true;
        using var client = Client();

        await Assert.ThrowsAsync<WeatherUnavailableException>(() => client.ConditionsAsync([Place], Token));

        Assert.Equal("/api/v1/conditions", Assert.Single(_received).Path);
    }
}
