namespace Zonedose.Garmin.Segments;

/// <summary>
/// The climbs of a track. First the stretches that keep going up: a short flat
/// or a dip does not end one. Then, in each, the part worth climbing: without
/// the gentle drag that leads to it or follows it.
/// </summary>
public static class ClimbFinder
{
    /// <summary>Losing more than this ends a climb.</summary>
    private const double MaxDropMeters = 10;

    /// <summary>So does going on for this long without gaining.</summary>
    private const double MaxPauseMeters = 200;

    /// <summary>Gaining less than this, in percent, is not gaining.</summary>
    private const double GainingGrade = 1;

    public static IReadOnlyList<Stretch> Find(TrackProfile profile, ClimbRules rules)
    {
        var altitude = profile.AltitudesMeters;
        double Gaining(int i) => altitude[i] - i * TrackProfile.StepMeters * GainingGrade / 100;
        var climbs = new List<Stretch>();
        var from = 0;
        while (from < profile.Last)
        {
            // The last step that was still going up, and the one where it starts again after a pause
            var (top, low) = (from, from);
            for (var i = from + 1; i <= profile.Last; i++)
            {
                if (Gaining(i) >= Gaining(top))
                {
                    (top, low) = (i, i);
                    continue;
                }
                low = Gaining(i) < Gaining(low) ? i : low;
                // The way back up after a dip is not part of the pause
                if ((low - top) * TrackProfile.StepMeters > MaxPauseMeters || altitude[top] - altitude[i] > MaxDropMeters)
                {
                    break;
                }
            }
            AddWorthwhile(altitude, from, top, rules, climbs);
            from = Math.Max(top, from + 1);
        }
        return climbs;
    }

    /// <summary>
    /// Adds, in order, the parts that gain the most beyond the least grade: the
    /// best one, then whatever is left on either side of it.
    /// </summary>
    private static void AddWorthwhile(double[] altitude, int from, int to, ClimbRules rules, List<Stretch> climbs)
    {
        if ((to - from) * TrackProfile.StepMeters < rules.MinLengthMeters)
        {
            return;
        }
        double Above(int i) => altitude[i] - i * TrackProfile.StepMeters * rules.MinGrade / 100;
        var (best, low) = (new Stretch(from, from), from);
        for (var i = from + 1; i <= to; i++)
        {
            if (Above(i) < Above(low))
            {
                low = i;
            }
            else if (Above(i) - Above(low) > Above(best.To) - Above(best.From))
            {
                best = new Stretch(low, i);
            }
        }
        if (best.To == best.From)
        {
            return;
        }
        AddWorthwhile(altitude, from, best.From, rules, climbs);
        // Its grade is above the least by construction
        if (best.LengthMeters >= rules.MinLengthMeters && altitude[best.To] - altitude[best.From] >= rules.MinGainMeters)
        {
            climbs.Add(best);
        }
        AddWorthwhile(altitude, best.To, to, rules, climbs);
    }
}
