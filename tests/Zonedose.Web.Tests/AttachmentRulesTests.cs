using Zonedose.Attachments;

namespace Zonedose.Web.Tests;

/// <summary>Which addresses are a post of Instagram, and how they are kept.</summary>
public sealed class AttachmentRulesTests
{
    [Theory]
    [InlineData("https://www.instagram.com/p/SYNTHETIC1/", "https://www.instagram.com/p/SYNTHETIC1/")]
    [InlineData(" https://www.instagram.com/p/Syn-th_1/?igsh=who-shared&utm_source=x ", "https://www.instagram.com/p/Syn-th_1/")]
    [InlineData("http://instagram.com/p/SYNTHETIC1", "https://www.instagram.com/p/SYNTHETIC1/")]
    [InlineData("Instagram.com/p/SYNTHETIC1#x", "https://www.instagram.com/p/SYNTHETIC1/")]
    [InlineData("https://m.instagram.com/reel/SYNTHETIC1/", "https://www.instagram.com/reel/SYNTHETIC1/")]
    [InlineData("https://www.instagram.com/reels/SYNTHETIC1/", "https://www.instagram.com/reel/SYNTHETIC1/")]
    [InlineData("https://www.instagram.com/tv/SYNTHETIC1/", "https://www.instagram.com/tv/SYNTHETIC1/")]
    [InlineData("https://www.instagram.com/a.synthetic_name/p/SYNTHETIC1/?img_index=2", "https://www.instagram.com/p/SYNTHETIC1/")]
    public void A_post_is_kept_without_what_can_say_who_shared_it(string address, string expected) =>
        Assert.Equal(expected, AttachmentRules.InstagramPost(address));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("https://www.instagram.com/")]
    [InlineData("https://www.instagram.com/a.synthetic_name/")]
    [InlineData("https://www.instagram.com/share/p/SYNTHETIC1/")]
    [InlineData("https://www.instagram.com/share/SYNTHETIC1/")]
    [InlineData("https://www.instagram.com/stories/a.synthetic_name/1234567890/")]
    [InlineData("https://www.instagram.com/p/a/")]
    [InlineData("https://www.instagram.com/p/SYNTHETIC1<script>")]
    [InlineData("https://example.test/p/SYNTHETIC1/")]
    [InlineData("https://instagram.com.example.test/p/SYNTHETIC1/")]
    [InlineData("https://example.test/instagram.com/p/SYNTHETIC1/")]
    [InlineData("https://someone@instagram.com/p/SYNTHETIC1/")]
    [InlineData("javascript:alert(1)//instagram.com/p/SYNTHETIC1/")]
    [InlineData("ftp://instagram.com/p/SYNTHETIC1/")]
    public void Anything_else_is_refused(string? address) => Assert.Null(AttachmentRules.InstagramPost(address));
}
