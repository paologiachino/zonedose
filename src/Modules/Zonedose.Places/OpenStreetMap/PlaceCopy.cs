using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OrchardCore.BackgroundTasks;

namespace Zonedose.Places.OpenStreetMap;

/// <summary>
/// Orchard runs this every hour, and nearly always there is nothing to do: so the first copy
/// comes soon after a deploy, and a failed one does not wait for another month.
/// </summary>
[BackgroundTask(
    Title = "Places of OpenStreetMap",
    Schedule = "25 * * * *",
    Description = "Renews once a month the copy of huts, passes, peaks and lakes.")]
public sealed class PlaceCopyTask : IBackgroundTask
{
    public Task DoWorkAsync(IServiceProvider serviceProvider, CancellationToken cancellationToken) =>
        serviceProvider.GetRequiredService<IOptions<PlacesOptions>>().Value.Scheduled
            ? serviceProvider.GetRequiredService<PlaceCopy>().RenewAsync(cancellationToken)
            : Task.CompletedTask;
}

/// <summary>Keeps the copy of the places of OpenStreetMap. A bad answer never takes away the ones there are.</summary>
public sealed class PlaceCopy(PlaceStore places, OverpassClient client, TimeProvider clock, ILogger<PlaceCopy> logger)
{
    private static readonly TimeSpan Lasts = TimeSpan.FromDays(30);
    private static readonly TimeSpan BetweenTries = TimeSpan.FromHours(6);

    private DateTimeOffset? _tried;

    /// <summary>Renews the copy if it is time; whether it did.</summary>
    public async Task<bool> RenewAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        if (!client.IsConfigured || now - _tried < BetweenTries)
        {
            return false;
        }
        var old = await places.StateAsync(ct);
        if (now - old?.RenewedAt < Lasts)
        {
            return false;
        }
        _tried = now;
        try
        {
            var found = await client.PlacesAsync(ct);
            if (found.Count == 0 || found.Count * 2 < old?.Count)
            {
                logger.LogWarning("Places of OpenStreetMap: {Found} is too few, the {Old} there were stay", found.Count, old?.Count ?? 0);
                return false;
            }
            await places.ReplaceAsync(found, now, ct);
            logger.LogInformation("Places of OpenStreetMap: {Found} copied", found.Count);
            return true;
        }
        catch (PlacesUnavailableException exception)
        {
            logger.LogWarning("Places of OpenStreetMap: the server {Reason}, the {Old} there were stay", exception.Message, old?.Count ?? 0);
            return false;
        }
    }
}
