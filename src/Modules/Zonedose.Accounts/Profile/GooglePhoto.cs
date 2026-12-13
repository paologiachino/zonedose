using System.Net;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Zonedose.Accounts.Profile;

/// <summary>Google did not give the photo.</summary>
public sealed class GooglePhotoUnavailableException(Exception? inner = null) : Exception("Google did not give the photo", inner);

/// <summary>How to reach Google's photo servers.</summary>
public sealed class GooglePhotoOptions
{
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>Replaces the network: tests put a fake Google here, so no test ever calls Google.</summary>
    public HttpMessageHandler? Handler { get; set; }
}

/// <summary>
/// The address of the photo of a Google account, as Google gives it at sign-in.
///
/// The server fetches it, so it must never be made to fetch anything else: only
/// Google's photo hosts are accepted (lh3.googleusercontent.com and the like).
/// Any name under googleusercontent.com would be too many: customers' Google
/// Cloud machines have names there too.
///
/// It is kept with the server-side session, not in the account: it goes away
/// with the session.
/// </summary>
public static partial class GooglePhotoAddress
{
    private const string SessionItem = "zonedose.google_photo";

    /// <returns>The address, for a photo of 512 pixels where Google's size suffix is there; null if not accepted.</returns>
    public static Uri? Parse(string? address)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri)
            || uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || uri.UserInfo.Length > 0
            || !PhotoHost().IsMatch(uri.Host))
        {
            return null;
        }
        return new Uri(SizeSuffix().Replace(uri.AbsoluteUri, $"=s{ProfilePhotoImage.Side}-c"));
    }

    /// <summary>Puts the address in a session about to open, if it is one accepted.</summary>
    public static void Remember(AuthenticationProperties session, string? address)
    {
        if (Parse(address) is { } uri)
        {
            session.Items[SessionItem] = uri.AbsoluteUri;
        }
    }

    /// <summary>The address in a session; null for a session without one.</summary>
    public static Uri? Recall(AuthenticationProperties? session) =>
        session?.Items.TryGetValue(SessionItem, out var address) == true ? Parse(address) : null;

    [GeneratedRegex(@"^lh[0-9]+\.googleusercontent\.com\z", RegexOptions.CultureInvariant)]
    private static partial Regex PhotoHost();

    [GeneratedRegex(@"=s[0-9]+-c\z", RegexOptions.CultureInvariant)]
    private static partial Regex SizeSuffix();
}

/// <summary>
/// Fetches the photo of a Google account: no redirects, a short time and a size
/// limit. The address is personal: it is never logged or put in an exception.
/// </summary>
public sealed class GooglePhotoClient : IDisposable
{
    private readonly HttpClient _http;

    public GooglePhotoClient(IOptions<GooglePhotoOptions> options)
    {
        _http = options.Value.Handler is { } handler
            ? new HttpClient(handler, disposeHandler: false)
            : new HttpClient(new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                PooledConnectionLifetime = TimeSpan.FromMinutes(15),
            });
        _http.Timeout = options.Value.Timeout;
        _http.MaxResponseContentBufferSize = ProfilePhotoImage.MaxBytes;
    }

    /// <summary>The photo as a clean JPEG.</summary>
    /// <exception cref="GooglePhotoUnavailableException">No answer, an unexpected one, or not an image.</exception>
    public async Task<byte[]> FetchAsync(Uri address, CancellationToken ct)
    {
        try
        {
            // Reads the whole body, within the time and size limits
            using var response = await _http.GetAsync(address, ct);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                throw new GooglePhotoUnavailableException();
            }
            return ProfilePhotoImage.Clean(await response.Content.ReadAsByteArrayAsync(ct));
        }
        catch (Exception e) when (e is HttpRequestException or InvalidPhotoException
            || (e is OperationCanceledException && !ct.IsCancellationRequested))
        {
            throw new GooglePhotoUnavailableException(e);
        }
    }

    public void Dispose() => _http.Dispose();
}
