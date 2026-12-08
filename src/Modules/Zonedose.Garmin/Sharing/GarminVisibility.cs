namespace Zonedose.Garmin.Sharing;

/// <summary>
/// Who may see an activity (decision 0004). Only <see cref="Public"/> and
/// <see cref="Private"/> today; friends, lists of people and groups come later
/// and widen the database check. A public activity is visible to other approved
/// accounts only while its owner's consent to <see cref="ConsentVersion"/> is active.
/// </summary>
public static class GarminVisibility
{
    public const string Private = "private";
    public const string Public = "public";
    public static readonly string[] All = [Private, Public];

    /// <summary>
    /// The version of the explanation a person consents to. When a later step
    /// widens what others see, it bumps this and older consents stop counting.
    /// </summary>
    public const string ConsentVersion = "1";
}
