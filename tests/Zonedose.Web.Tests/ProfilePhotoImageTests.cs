using System.Text;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using Zonedose.Accounts.Profile;

namespace Zonedose.Web.Tests;

/// <summary>What becomes of the image a person sends as their photo. No database needed.</summary>
public sealed class ProfilePhotoImageTests
{
    public static TheoryData<string> Accepted => ["jpeg", "png", "webp"];

    public static TheoryData<string> Refused => ["svg", "gif", "text", "empty", "only a header", "half a jpeg"];

    [Theory]
    [MemberData(nameof(Accepted))]
    public void Every_accepted_format_becomes_a_512_square_jpeg(string format)
    {
        var source = format switch
        {
            "jpeg" => TestImages.Jpeg(300, 200),
            "png" => TestImages.Png(300, 200),
            _ => TestImages.Webp(300, 200),
        };

        var result = ProfilePhotoImage.Square(source);

        var info = Image.Identify(result);
        Assert.Equal("JPEG", Image.DetectFormat(result).Name);
        Assert.Equal((512, 512), (info.Width, info.Height));
    }

    [Fact]
    public void Metadata_with_a_gps_position_is_gone()
    {
        var source = TestImages.JpegWithGps(600, 600);
        Assert.NotNull(Image.Identify(source).Metadata.ExifProfile);

        foreach (var result in new[] { ProfilePhotoImage.Square(source), ProfilePhotoImage.Clean(source) })
        {
            var metadata = Image.Identify(result).Metadata;
            Assert.Null(metadata.ExifProfile);
            Assert.Null(metadata.XmpProfile);
            Assert.Null(metadata.IptcProfile);
            Assert.Null(metadata.IccProfile);
            Assert.DoesNotContain("Test Camera", Encoding.Latin1.GetString(result), StringComparison.Ordinal);
        }
    }

    [Fact]
    public void Transparent_parts_become_white()
    {
        var result = ProfilePhotoImage.Square(TestImages.Png(100, 100, new Rgba32(0, 0, 0, 0)));

        using var image = Image.Load<Rgba32>(result);
        var pixel = image[256, 256];
        Assert.True(pixel is { R: > 250, G: > 250, B: > 250 }, $"Expected white, got {pixel}");
    }

    [Theory]
    [MemberData(nameof(Refused))]
    public void Anything_else_is_refused(string kind)
    {
        var jpeg = TestImages.Jpeg(400, 400);
        var source = kind switch
        {
            "svg" => Encoding.UTF8.GetBytes("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"><script/></svg>"),
            "gif" => TestImages.Gif(50, 50),
            "text" => Encoding.UTF8.GetBytes("not an image"),
            "empty" => [],
            "only a header" => jpeg[..200],
            _ => jpeg[..(jpeg.Length / 2)],
        };

        Assert.Throws<InvalidPhotoException>(() => ProfilePhotoImage.Square(source));
        Assert.Throws<InvalidPhotoException>(() => ProfilePhotoImage.Clean(source));
    }

    [Fact]
    public void Too_many_pixels_are_refused()
    {
        Assert.Throws<InvalidPhotoException>(() => ProfilePhotoImage.Square(TestImages.Png(2049, 10)));
        Assert.Throws<InvalidPhotoException>(() => ProfilePhotoImage.Square(TestImages.Png(10, 2049)));
        _ = ProfilePhotoImage.Square(TestImages.Png(2048, 2048));
    }

    [Fact]
    public void Clean_keeps_the_proportions()
    {
        var info = Image.Identify(ProfilePhotoImage.Clean(TestImages.Png(300, 200)));

        Assert.Equal((300, 200), (info.Width, info.Height));
    }
}
