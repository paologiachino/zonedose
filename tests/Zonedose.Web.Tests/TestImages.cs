using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Gif;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.Metadata.Profiles.Exif;
using SixLabors.ImageSharp.PixelFormats;

namespace Zonedose.Web.Tests;

/// <summary>Images drawn by the tests: plain colours, never a real photo.</summary>
internal static class TestImages
{
    public static byte[] Jpeg(int width, int height, Rgba32? color = null) => Draw(new JpegEncoder(), width, height, color);

    public static byte[] Png(int width, int height, Rgba32? color = null) =>
        Draw(new PngEncoder { ColorType = PngColorType.RgbWithAlpha }, width, height, color);

    public static byte[] Webp(int width, int height) => Draw(new WebpEncoder(), width, height, null);

    public static byte[] Gif(int width, int height) => Draw(new GifEncoder(), width, height, null);

    /// <summary>A JPEG that says where it was taken, as phones write it (a made-up place).</summary>
    public static byte[] JpegWithGps(int width, int height)
    {
        using var image = new Image<Rgba32>(width, height, Color.Teal);
        var exif = new ExifProfile();
        exif.SetValue(ExifTag.GPSLatitude, [new Rational(1, 1), new Rational(2, 1), new Rational(3, 1)]);
        exif.SetValue(ExifTag.GPSLatitudeRef, "N");
        exif.SetValue(ExifTag.Make, "Test Camera");
        image.Metadata.ExifProfile = exif;
        using var stream = new MemoryStream();
        image.Save(stream, new JpegEncoder());
        return stream.ToArray();
    }

    private static byte[] Draw(IImageEncoder encoder, int width, int height, Rgba32? color)
    {
        using var image = new Image<Rgba32>(width, height, color ?? new Rgba32(0, 128, 128));
        using var stream = new MemoryStream();
        image.Save(stream, encoder);
        return stream.ToArray();
    }
}
