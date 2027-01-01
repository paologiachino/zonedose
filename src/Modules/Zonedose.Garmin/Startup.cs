using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using OrchardCore.BackgroundTasks;
using OrchardCore.Data.Migration;
using OrchardCore.Modules;
using OrchardCore.Users.Handlers;
using Zonedose.Garmin.Accounts;
using Zonedose.Garmin.Activities;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Daily;
using Zonedose.Garmin.Keys;
using Zonedose.Garmin.Segments;
using Zonedose.Garmin.Sharing;
using Zonedose.Garmin.Tracks;

namespace Zonedose.Garmin;

public sealed class Startup : StartupBase
{
    public override void ConfigureServices(IServiceCollection services)
    {
        // The host may provide its own clock (tests do)
        services.TryAddSingleton(TimeProvider.System);

        services.AddDataMigration<GarminKeyMigrations>();
        services.AddDataMigration<GarminActivityMigrations>();
        services.AddDataMigration<GarminSharingMigrations>();
        services.AddSingleton<GarminSharingStore>();
        services.AddSingleton<GarminKeyStore>();
        services.AddSingleton<GarminActivityStore>();
        services.AddSingleton<GarminTrackStore>();
        services.AddSingleton<GarminSegmentStore>();
        services.AddSingleton<SegmentExaminer>();
        services.AddSingleton<SegmentProposer>();
        services.AddDataMigration<GarminDailyMigrations>();
        services.AddSingleton<GarminDailyStore>();
        services.AddSingleton<GarminDailySync>();
        services.AddSingleton<GarminCurves>();

        services.AddDataMigration<GarminOrphanMigrations>();
        services.AddScoped<IUserEventHandler, GarminAccountCleanup>();

        // Options so the tests can replace the network with a fake Garmin
        services.AddOptions<GarminOptions>();
        services.AddSingleton<GarminClient>();
        services.AddSingleton<GarminSync>();

        // Every hour; scoped, because the user list comes from Orchard's session
        services.AddScoped<GarminScheduledSync>();
        services.AddSingleton<IBackgroundTask, GarminSyncTask>();
        services.AddScoped<GarminSegmentCatchUp>();
        services.AddSingleton<IBackgroundTask, GarminSegmentTask>();
    }
}
