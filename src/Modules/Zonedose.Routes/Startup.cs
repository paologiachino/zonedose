using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using OrchardCore.Data.Migration;
using OrchardCore.Modules;
using OrchardCore.Users.Handlers;

namespace Zonedose.Routes;

public sealed class Startup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        // The host may provide its own clock (tests do)
        services.TryAddSingleton(TimeProvider.System);

        services.AddDataMigration<RouteMigrations>();
        services.AddSingleton<RouteStore>();
        services.AddSingleton<RouteSegments>();
        services.AddScoped<IUserEventHandler, RouteCleanup>();
    }
}
