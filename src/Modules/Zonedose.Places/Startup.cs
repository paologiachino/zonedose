using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using OrchardCore.BackgroundTasks;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell.Configuration;
using OrchardCore.Modules;
using OrchardCore.Users.Handlers;
using Zonedose.Places.OpenStreetMap;

namespace Zonedose.Places;

public sealed class Startup(IShellConfiguration configuration) : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        // The host may provide its own clock (tests do)
        services.TryAddSingleton(TimeProvider.System);

        services.AddDataMigration<PoiMigrations>();
        services.AddSingleton<PoiStore>();
        services.AddScoped<IUserEventHandler, PoiCleanup>();

        services.Configure<PlacesOptions>(configuration.GetSection(PlacesOptions.Section));
        services.AddSingleton<OverpassClient>();
        services.AddSingleton<PlaceStore>();
        services.AddSingleton<PlaceCopy>();
        services.AddSingleton<IBackgroundTask, PlaceCopyTask>();
    }
}
