using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OrchardCore.BackgroundTasks;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Api;
using Zonedose.Garmin.Keys;

namespace Zonedose.Garmin.Activities;

/// <summary>What one scheduled run did, user by user.</summary>
public sealed record GarminScheduledRun(int Synced, int Skipped, int Failed);

/// <summary>
/// Orchard runs this every hour, at a quarter past, in each tenant where the
/// module is enabled (Orchard's background service, with its own lock so two
/// runs never overlap). The work is in <see cref="GarminScheduledSync"/>.
/// </summary>
[BackgroundTask(
    Title = "Garmin sync",
    Schedule = "15 * * * *",
    Description = "Brings new Garmin activities for every active user with a key.")]
public sealed class GarminSyncTask : IBackgroundTask
{
    public Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken) =>
        serviceProvider.GetRequiredService<IOptions<GarminOptions>>().Value.ScheduledSync
            ? serviceProvider.GetRequiredService<GarminScheduledSync>().RunAsync(cancellationToken)
            : Task.CompletedTask;
}

/// <summary>
/// One sync for every active user with a key, one user after the other.
/// Skipped: users who are not active (pending or disabled), who saved no key,
/// or whose key Garmin refused last time (until they save a new one). One
/// user's failure never stops the others. The run at 03:15 UTC is a full
/// sync, to pick up what changed on Garmin in older activities.
///
/// The users come from Orchard's user store; the RLS tables could not list
/// them anyway, since every query sees only the user it set.
/// </summary>
public sealed class GarminScheduledSync(
    UserAdministration users,
    GarminKeyStore keys,
    GarminSync sync,
    TimeProvider time,
    ILogger<GarminScheduledSync> logger)
{
    /// <summary>Whether a run at this time reads the whole history.</summary>
    public static bool IsFullSyncTime(DateTimeOffset now) => now.UtcDateTime.Hour == GarminSync.FullSyncHourUtc;

    /// <param name="full">Full or incremental; by default from the clock (<see cref="IsFullSyncTime"/>).</param>
    public async Task<GarminScheduledRun> RunAsync(CancellationToken ct, bool? full = null)
    {
        int synced = 0, skipped = 0, failed = 0;
        var fullSync = full ?? IsFullSyncTime(time.GetUtcNow());
        foreach (var user in await users.ListAsync(Account.Active))
        {
            ct.ThrowIfCancellationRequested();
            var status = await keys.GetStatusAsync(user.UserId, ct);
            if (status is null || status.KeyRejected)
            {
                skipped++;
                continue;
            }
            try
            {
                await sync.SyncAsync(user.UserId, GarminSync.TracksPerScheduledSync, fullSync, ct);
                synced++;
            }
            catch (Exception exception) when (exception is GarminKeyRejectedException or GarminUnavailableException)
            {
                // Already recorded and logged by the sync
                failed++;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                logger.LogError(exception, "Scheduled Garmin sync for user {UserId} failed", user.UserId);
                failed++;
            }
        }
        logger.LogInformation("Scheduled Garmin sync: {Synced} users synced, {Skipped} skipped, {Failed} failed", synced, skipped, failed);
        return new GarminScheduledRun(synced, skipped, failed);
    }
}
