namespace Zonedose.Garmin.Segments;

/// <summary>
/// The flat stretches of a track that the person covers again and again: the
/// terrain alone cannot tell which flat is worth a segment, repetition can.
///
/// Between climbs and stops, it walks along the track together with the other
/// activities that were there at the start, and ends a stretch where too few of
/// them go on, where many more join, where the ground is no longer flat, or
/// where the track comes back on itself.
/// </summary>
public static class FlatFinder
{
    /// <summary>The walk looks around every this many steps (50 m).</summary>
    private const int Stride = 5;

    /// <summary>Steps in the kilometre over which the swing of the altitude is measured.</summary>
    private const int Kilometre = (int)(1000 / TrackProfile.StepMeters);

    /// <summary>Highest less lowest point allowed in any kilometre, unless the allowed grade alone makes more.</summary>
    private const double MaxSwingMeters = 10;

    /// <summary>Others must stay this many steps before they count as having joined, not crossed.</summary>
    private const int JoinedSteps = 10;

    /// <summary>Being where it was at least this many steps ago, the track has come back on itself.</summary>
    private const int BackSteps = 30;

    /// <param name="profile">The track to look at.</param>
    /// <param name="climbs">Its climbs, in order: a flat ends where one begins.</param>
    /// <param name="routes">Where the person's activities of that sport went, this one included.</param>
    /// <param name="rules">What counts as flat.</param>
    /// <param name="minActivities">How many activities must have covered it.</param>
    public static IReadOnlyList<Stretch> Find(
        TrackProfile profile, IReadOnlyList<Stretch> climbs, RouteIndex routes, FlatRules rules, int minActivities)
    {
        var flats = new List<Stretch>();
        foreach (var part in Parts(profile, climbs))
        {
            var from = part.From;
            while ((part.To - from) * TrackProfile.StepMeters >= rules.MinLengthMeters)
            {
                var to = Walk(profile, routes, from, part.To, rules, minActivities);
                flats.AddRange(Cut(new Stretch(from, to), rules.MaxLengthMeters)
                    .Where(s => s.LengthMeters >= rules.MinLengthMeters && Math.Abs(Grade(profile, s)) <= rules.MaxGrade));
                from = Math.Max(to, from + Stride);
            }
        }
        return flats;
    }

    /// <summary>What is left of the track between its climbs and the places where the person stopped.</summary>
    private static IEnumerable<Stretch> Parts(TrackProfile profile, IReadOnlyList<Stretch> climbs)
    {
        var from = 0;
        foreach (var climb in climbs.Append(new Stretch(profile.Last, profile.Last)))
        {
            for (var i = from; i < climb.From; i++)
            {
                if (profile.StopsAfter[i])
                {
                    yield return new Stretch(from, i);
                    from = i + 1;
                }
            }
            yield return new Stretch(from, climb.From);
            from = climb.To;
        }
    }

    /// <summary>The last step of the stretch that begins here; the first one if none does.</summary>
    private static int Walk(TrackProfile profile, RouteIndex routes, int from, int last, FlatRules rules, int minActivities)
    {
        IReadOnlySet<long> Around(int step) => routes.At(profile.Longitudes[step], profile.Latitudes[step], profile.Heading(step));

        // Who was here at the start and is still along; true if seen at the last look
        var along = Around(from).ToDictionary(id => id, _ => true);
        // Fewer than half of those at the start is too few, and so is fewer than the least
        var enough = Math.Max(minActivities, (along.Count + 1) / 2);
        if (along.Count < enough)
        {
            return from;
        }
        var maxSwing = Math.Max(MaxSwingMeters, rules.MaxGrade / 100 * Kilometre * TrackProfile.StepMeters);
        var ground = new RouteIndex(0);
        var (to, joined) = (from, -1);
        for (var i = from; i <= last; i += Stride)
        {
            var around = Around(i);
            // Missing once is an error of the position, twice in a row is another road
            foreach (var (id, seen) in along)
            {
                if (around.Contains(id))
                {
                    along[id] = true;
                }
                else if (seen)
                {
                    along[id] = false;
                }
                else
                {
                    along.Remove(id);
                }
            }
            if (along.Count < enough || Swing(profile, Math.Max(from, i - Kilometre), i) > maxSwing || CameBack(profile, ground, i))
            {
                break;
            }
            joined = around.Count <= 2 * along.Count ? -1 : joined < 0 ? i : joined;
            if (joined >= 0 && i - joined >= JoinedSteps)
            {
                return joined;
            }
            if (along.Values.Count(seen => seen) >= enough)
            {
                // The last look can fall short of the end
                to = last - i < Stride ? last : i;
            }
        }
        return to;
    }

    private static bool CameBack(TrackProfile profile, RouteIndex ground, int step)
    {
        var (lon, lat, heading) = (profile.Longitudes[step], profile.Latitudes[step], profile.Heading(step));
        if (ground.At(lon, lat, heading).Any(earlier => step - earlier >= BackSteps))
        {
            return true;
        }
        ground.Add(step, lon, lat, heading);
        return false;
    }

    private static double Swing(TrackProfile profile, int from, int to)
    {
        var (low, high) = (double.MaxValue, double.MinValue);
        for (var i = from; i <= to; i++)
        {
            (low, high) = (Math.Min(low, profile.AltitudesMeters[i]), Math.Max(high, profile.AltitudesMeters[i]));
        }
        return high - low;
    }

    private static double Grade(TrackProfile profile, Stretch s) =>
        100 * (profile.AltitudesMeters[s.To] - profile.AltitudesMeters[s.From]) / s.LengthMeters;

    /// <summary>Equal parts none of which is longer than the maximum.</summary>
    private static IEnumerable<Stretch> Cut(Stretch s, double maxLength)
    {
        var parts = Math.Max(1, (int)Math.Ceiling(s.LengthMeters / maxLength));
        return Enumerable.Range(0, parts)
            .Select(p => new Stretch(s.From + (s.To - s.From) * p / parts, s.From + (s.To - s.From) * (p + 1) / parts));
    }
}
