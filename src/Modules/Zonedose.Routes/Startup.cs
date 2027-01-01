using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell.Configuration;
using OrchardCore.Modules;
using OrchardCore.Users.Handlers;
using Zonedose.Routes.Planning;
using Zonedose.Routes.Weather;

namespace Zonedose.Routes;

public sealed class Startup(IShellConfiguration configuration) : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        // The host may provide its own clock (tests do)
        services.TryAddSingleton(TimeProvider.System);

        services.AddDataMigration<RouteMigrations>();
        services.AddSingleton<RouteStore>();
        services.AddSingleton<RouteSegments>();
        services.AddScoped<IUserEventHandler, RouteCleanup>();

        services.Configure<WeatherOptions>(configuration.GetSection(WeatherOptions.Section));
        services.AddSingleton<WeatherClient>();

        services.Configure<RoutingOptions>(configuration.GetSection(RoutingOptions.Section));
        services.AddSingleton<RoutingClient>();
    }
}
