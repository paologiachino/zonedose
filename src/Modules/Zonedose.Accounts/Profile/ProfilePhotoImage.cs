using SkiaSharp;

namespace Zonedose.Accounts.Profile;

/// <summary>The bytes are not an image Zonedose accepts as a photo.</summary>
public sealed class InvalidPhotoException(string message) : Exception(message);

/// <summary>
/// Turns bytes from outside (a person's upload, Google) into a JPEG of ours.
///
/// The bytes received are never kept: the pixels are drawn on a new white image,
/// so metadata (the GPS position of a phone photo included) and anything hidden
/// in the file stay behind. A rotation written in the metadata is not applied:
/// the browser has already applied it when it crops.
/// </summary>
public static class ProfilePhotoImage
{
    /// <summary>Width and height of a stored photo, in pixels.</summary>
    public const int Side = 512;

    /// <summary>Largest width or height opened.</summary>
    public const int MaxSide = 2048;

    /// <summary>Largest file opened.</summary>
    public const int MaxBytes = 2 * 1024 * 1024;

    private const int JpegQuality = 88;

    /// <summary>The photo to store: a square, cropped around the centre if the source is not one.</summary>
    /// <exception cref="InvalidPhotoException">Not a JPEG, PNG or WebP image, broken, or too large.</exception>
    public static byte[] Square(byte[] source)
    {
        using var image = Open(source);
        return Redraw(image, CentralSquare(image), Side, Side);
    }

    /// <summary>The same image and proportions, without its metadata.</summary>
    /// <exception cref="InvalidPhotoException">Not a JPEG, PNG or WebP image, broken, or too large.</exception>
    public static byte[] Clean(byte[] source)
    {
        using var image = Open(source);
        return Redraw(image, SKRect.Create(image.Width, image.Height), image.Width, image.Height);
    }

    /// <summary>
    /// The same image and proportions, at most <paramref name="longestSide"/> pixels a side, and a
    /// square of <paramref name="thumbnailSide"/> from its centre. A small image is not made larger.
    /// </summary>
    /// <exception cref="InvalidPhotoException">Not a JPEG, PNG or WebP image, broken, or too large.</exception>
    public static (byte[] Image, byte[] Thumbnail) WithThumbnail(byte[] source, int longestSide, int thumbnailSide)
    {
        using var image = Open(source);
        var scale = Math.Min(1.0, (double)longestSide / Math.Max(image.Width, image.Height));
        return (
            Redraw(image, SKRect.Create(image.Width, image.Height),
                Math.Max(1, (int)Math.Round(image.Width * scale)), Math.Max(1, (int)Math.Round(image.Height * scale))),
            Redraw(image, CentralSquare(image), thumbnailSide, thumbnailSide));
    }

    private static SKRect CentralSquare(SKImage image)
    {
        var side = Math.Min(image.Width, image.Height);
        return SKRect.Create((image.Width - side) / 2f, (image.Height - side) / 2f, side, side);
    }

    private static SKImage Open(byte[] source)
    {
        if (source.Length is 0 or > MaxBytes)
        {
            throw new InvalidPhotoException("The file is empty or too large");
        }
        using var data = SKData.CreateCopy(source);
        using var codec = SKCodec.Create(data);
        // What the file is, not what it claims to be
        if (codec?.EncodedFormat is not (SKEncodedImageFormat.Jpeg or SKEncodedImageFormat.Png or SKEncodedImageFormat.Webp))
        {
            throw new InvalidPhotoException("Not a JPEG, PNG or WebP image");
        }
        // Known from the header, before decoding: a small file can unpack into a huge image
        if (codec.Info.Width > MaxSide || codec.Info.Height > MaxSide)
        {
            throw new InvalidPhotoException($"The image is larger than {MaxSide} pixels");
        }
        // Colours of any profile become sRGB, so the profile can go
        using var srgb = SKColorSpace.CreateSrgb();
        using var pixels = new SKBitmap(new SKImageInfo(
            codec.Info.Width, codec.Info.Height, SKColorType.Rgba8888, SKAlphaType.Premul, srgb));
        // Anything but Success is a damaged or incomplete file
        if (codec.GetPixels(pixels.Info, pixels.GetPixels()) != SKCodecResult.Success)
        {
            throw new InvalidPhotoException("The image is damaged");
        }
        return SKImage.FromBitmap(pixels);
    }

    private static byte[] Redraw(SKImage image, SKRect part, int width, int height)
    {
        using var surface = SKSurface.Create(new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul));
        surface.Canvas.Clear(SKColors.White);
        // Mipmaps: without them a large image shrinks with jagged edges
        surface.Canvas.DrawImage(image, part, SKRect.Create(width, height),
            new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        using var result = surface.Snapshot();
        using var jpeg = result.Encode(SKEncodedImageFormat.Jpeg, JpegQuality);
        return jpeg.ToArray();
    }
}
