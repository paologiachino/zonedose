using System.Text.Json.Serialization;

namespace Zonedose.Routes.Weather;

/// <summary>meteo-vda's /api/v1/webcams: a list kept by hand, which holds no picture.</summary>
public sealed record WebcamsAnswer(
    [property: JsonPropertyName("webcams")] IReadOnlyList<WebcamAnswer> Webcams);

public sealed record WebcamAnswer(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("source")] string Source,
    [property: JsonPropertyName("page_url")] string PageUrl,
    [property: JsonPropertyName("image_url")] string? ImageUrl = null,
    [property: JsonPropertyName("embed_url")] string? EmbedUrl = null,
    [property: JsonPropertyName("latitude")] double? Latitude = null,
    [property: JsonPropertyName("longitude")] double? Longitude = null);

/// <summary>Every webcam with a place, for the maps.</summary>
public sealed record WebcamsOut(
    [property: JsonPropertyName("webcams")] WebcamOut[] Webcams)
{
    public static WebcamsOut Of(WebcamsAnswer answer) => new([.. answer.Webcams.Select(OnMap).OfType<WebcamOut>()]);

    private static WebcamOut? OnMap(WebcamAnswer w) => w is { Latitude: { } latitude, Longitude: { } longitude }
        ? new WebcamOut(w.Id, w.Name, w.Source, w.PageUrl, w.ImageUrl, w.EmbedUrl, latitude, longitude)
        : null;
}

/// <summary>A webcam of someone else. Its picture stays with its source, which is to be named beside it.</summary>
/// <param name="ImageUrl">The last photo; null when there is a view instead.</param>
/// <param name="EmbedUrl">What the source offers for an iframe.</param>
public sealed record WebcamOut(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("source")] string Source,
    [property: JsonPropertyName("page_url")] string PageUrl,
    [property: JsonPropertyName("image_url")] string? ImageUrl,
    [property: JsonPropertyName("embed_url")] string? EmbedUrl,
    [property: JsonPropertyName("latitude")] double Latitude,
    [property: JsonPropertyName("longitude")] double Longitude);
