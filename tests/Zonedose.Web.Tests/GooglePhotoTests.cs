using System.Net;
using SixLabors.ImageSharp;
using Zonedose.Accounts.Profile;

namespace Zonedose.Web.Tests;

/// <summary>
/// The photo of the Google account, read only when the person asks, and only
/// from Google's photo hosts.
/// </summary>
[Collection(OrchardCollection.Name)]
public sealed class GooglePhotoTests(OrchardFixture orchard)
{
    private const string Path = "/api/profile/photo/google";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static string NewAddress() => $"https://lh3.googleusercontent.com/a/{Guid.NewGuid():N}=s96-c";

    private async Task<HttpClient> ActiveUserAsync(string? picture) =>
        (await orchard.ActiveUserAsync(GoogleUser.New() with { Picture = picture })).Client;

    [Theory]
    [InlineData("https://lh3.googleusercontent.com/a/test=s96-c", "https://lh3.googleusercontent.com/a/test=s512-c")]
    [InlineData("https://lh6.googleusercontent.com/a/test", "https://lh6.googleusercontent.com/a/test")]
    public void A_google_photo_address_is_accepted_and_asks_for_512_pixels(string address, string expected) =>
        Assert.Equal(expected, GooglePhotoAddress.Parse(address)?.AbsoluteUri);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("/a/test")]
    [InlineData("http://lh3.googleusercontent.com/a/test")]
    [InlineData("https://lh3.googleusercontent.com:8443/a/test")]
    [InlineData("https://someone@lh3.googleusercontent.com/a/test")]
    [InlineData("https://evil.googleusercontent.com/a/test")]
    [InlineData("https://1.2.3.4.bc.googleusercontent.com/a/test")]
    [InlineData("https://lh3.googleusercontent.com.example.test/a/test")]
    [InlineData("https://lh3-googleusercontent.com/a/test")]
    [InlineData("https://127.0.0.1/a/test")]
    public void Any_other_address_is_refused(string? address) => Assert.Null(GooglePhotoAddress.Parse(address));

    [Fact]
    public async Task Only_active_users_reach_the_google_photo()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var anonymous = orchard.ClientFor(OrchardFixture.SiteHost);
        var pending = await orchard.SignedInAsync(GoogleUser.New());

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Path, Token)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.GetAsync(Path, Token)).StatusCode);
    }

    [Fact]
    public async Task The_google_photo_is_fetched_when_asked_and_not_saved()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var address = NewAddress();
        var large = address.Replace("=s96-c", "=s512-c", StringComparison.Ordinal);
        orchard.Google.Photos[large] = () => FakeGoogle.Photo(TestImages.JpegWithGps(512, 512));
        var user = await ActiveUserAsync(address);
        Assert.DoesNotContain(large, orchard.Google.PhotoRequests);

        var response = await user.GetAsync(Path, Token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Single(orchard.Google.PhotoRequests, large);
        Assert.Equal("image/jpeg", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.True(response.Headers.CacheControl!.NoStore);
        var info = Image.Identify(await response.Content.ReadAsByteArrayAsync(Token));
        Assert.Equal((512, 512), (info.Width, info.Height));
        Assert.Null(info.Metadata.ExifProfile);
        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync("/api/profile/photo", Token)).StatusCode);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("https://photos.example.test/a/test")]
    public async Task Without_a_google_photo_the_answer_is_404(string? picture)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var user = await ActiveUserAsync(picture);

        Assert.Equal(HttpStatusCode.NotFound, (await user.GetAsync(Path, Token)).StatusCode);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("redirect")]
    [InlineData("too large")]
    [InlineData("not an image")]
    [InlineData("unreachable")]
    [InlineData("slow")]
    public async Task A_failure_at_google_is_502(string failure)
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var address = $"https://lh3.googleusercontent.com/a/{Guid.NewGuid():N}";
        orchard.Google.Photos[address] = () => failure switch
        {
            "missing" => new HttpResponseMessage(HttpStatusCode.NotFound),
            "redirect" => new HttpResponseMessage(HttpStatusCode.Found) { Headers = { Location = new Uri("http://127.0.0.1/") } },
            "too large" => FakeGoogle.Photo(new byte[2 * 1024 * 1024 + 1]),
            "not an image" => FakeGoogle.Photo("<html></html>"u8.ToArray()),
            "unreachable" => throw new HttpRequestException("unreachable"),
            _ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new StalledStream()) },
        };
        var user = await ActiveUserAsync(address);

        Assert.Equal(HttpStatusCode.BadGateway, (await user.GetAsync(Path, Token)).StatusCode);
        Assert.DoesNotContain(orchard.Logs.Lines, line => line.Contains(address, StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_address_survives_a_session_renewal()
    {
        Assert.SkipWhen(OrchardFixture.Skip, OrchardFixture.SkipReason);
        var address = $"https://lh3.googleusercontent.com/a/{Guid.NewGuid():N}";
        orchard.Google.Photos[address] = () => FakeGoogle.Photo(TestImages.Jpeg(96, 96));
        var user = await ActiveUserAsync(address);

        // Past half of the 30 days the cookie is renewed, and the security stamp re-checked
        orchard.Clock.Advance(TimeSpan.FromDays(16));
        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync("/api/auth/me", Token)).StatusCode);
        orchard.Clock.Advance(TimeSpan.FromDays(16));

        Assert.Equal(HttpStatusCode.OK, (await user.GetAsync(Path, Token)).StatusCode);
    }

    /// <summary>An answer that starts and never arrives.</summary>
    private sealed class StalledStream : MemoryStream
    {
        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
            return 0;
        }

        public override async Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            await ReadAsync(buffer.AsMemory(offset, count), cancellationToken);
    }
}
