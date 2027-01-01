using System.Text.RegularExpressions;

namespace Zonedose.Attachments;

/// <summary>What can be attached.</summary>
public static partial class AttachmentRules
{
    public const int MaxCaptionLength = 200;
    public const int MaxTitleLength = 100;

    /// <summary>The caption without spaces around it, null when empty; false if it is too long or not on one line.</summary>
    public static bool TryCaption(string? caption, out string? valid)
    {
        valid = caption?.Trim() is { Length: > 0 } text ? text : null;
        return valid is null || (valid.Length <= MaxCaptionLength && !valid.Any(char.IsControl));
    }

    /// <summary>The title without spaces around it; null if nothing is left, it is too long or not on one line.</summary>
    public static string? Title(string? title) =>
        title?.Trim() is { Length: > 0 and <= MaxTitleLength } valid && !valid.Any(char.IsControl) ? valid : null;

    /// <summary>
    /// The address of a post or of a reel of Instagram, written in one way; null if it is not one.
    /// Built again from the code of the post: what follows it in the address can say who shared the
    /// link. An address like instagram.com/share/... is not one: only Instagram knows its post.
    /// </summary>
    public static string? InstagramPost(string? address)
    {
        if (address is not { Length: <= 2000 } || Post().Match(address.Trim()) is not { Success: true } match)
        {
            return null;
        }
        var kind = match.Groups["kind"].Value is "reels" ? "reel" : match.Groups["kind"].Value;
        return $"https://www.instagram.com/{kind}/{match.Groups["code"].Value}/";
    }

    [GeneratedRegex(
        @"\A(?i:(?:https?://)?(?:www\.|m\.)?instagram\.com/)(?!share/)(?:[A-Za-z0-9._]{1,30}/)?(?<kind>p|reels?|tv)/(?<code>[A-Za-z0-9_-]{5,64})(?:[/?#].*)?\z",
        RegexOptions.CultureInvariant)]
    private static partial Regex Post();
}
