using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OrchardCore.BackgroundTasks;
using Zonedose.Accounts.Services;
using Zonedose.Garmin.Api;

namespace Zonedose.Garmin.Segments;

/// <summary>
/// Orchard runs this every hour, half an hour after the Garmin sync so the two
/// do not compete. The work is in <see cref="GarminSegmentCatchUp"/>.
/// </summary>
[BackgroundTask(
    Title = "Garmin segments",
    Schedule = "45 * * * *",
    Description = "Compares with the segments the activities the sync did not examine, and looks for stretches to propose as segments.")]
public sealed class GarminSegmentTask : IBackgroundTask
{
    public Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken) =>
        serviceProvider.GetRequiredService<IOptions<GarminOptions>>().Value.ScheduledSync
            ? serviceProvider.GetRequiredService<GarminSegmentCatchUp>().RunAsync(cancellationToken)
            : Task.CompletedTask;
}

/// <summary>
/// Works through the history of every active user, with or without a working
/// Garmin key: that is why it is not a step of the Garmin sync, which skips
/// those without one. One user's failure never stops the others.
/// </summary>
public sealed class GarminSegmentCatchUp(UserAdministration users, SegmentExaminer examiner, SegmentProposer proposer, ILogger<GarminSegmentCatchUp> logger)
{
    /// <summary>Activities examined, and as many searched for proposals, for each user in one run: a history of a few hundred takes some hours.</summary>
    public const int ActivitiesPerRun = 100;

    public async Task RunAsync(CancellationToken ct)
    {
        int examined = 0, searched = 0;
        foreach (var user in await users.ListAsync(Account.Active))
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                examined += await examiner.CatchUpAsync(user.UserId, ActivitiesPerRun, ct);
                searched += await proposer.LookAsync(user.UserId, ActivitiesPerRun, ct);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                logger.LogError("Segments of user {UserId} could not be brought up to date: {Error}", user.UserId, exception.GetType().Name);
            }
        }
        logger.LogInformation("Garmin segments: {Examined} activities examined, {Searched} searched for proposals", examined, searched);
    }
}
