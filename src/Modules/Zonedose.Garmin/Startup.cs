using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using OrchardCore.Data.Migration;
using OrchardCore.Modules;
using Zonedose.Garmin.Keys;

namespace Zonedose.Garmin;

public sealed class Startup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        // The host may provide its own clock (tests do)
        services.TryAddSingleton(TimeProvider.System);

        services.AddDataMigration<GarminKeyMigrations>();
        services.AddSingleton<GarminKeyStore>();
    }
}
