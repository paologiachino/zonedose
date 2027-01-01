using System.Text.Json.Serialization;
using Npgsql;
using NpgsqlTypes;
using OrchardCore.Environment.Shell;
using Zonedose.Accounts.Services;
using Zonedose.Garmin;
using Zonedose.Garmin.Activities;
using Zonedose.Places;

namespace Zonedose.Attachments;

/// <summary>What something is attached to.</summary>
public enum AttachedTo
{
    Activity,
    Poi,
}

public sealed record Photo(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("caption")] string? Caption);

public sealed record Post(
    [property: JsonPropertyName("id")] long Id,
    [property: JsonPropertyName("url")] string Url,
    [property: JsonPropertyName("title")] string Title);

public sealed record Attachments(
    [property: JsonPropertyName("photos")] IReadOnlyList<Photo> Photos,
    [property: JsonPropertyName("posts")] IReadOnlyList<Post> Posts);

/// <summary>There is no room for another.</summary>
public sealed class TooManyAttachmentsException(string message) : Exception(message);

/// <summary>
/// Photos and posts on each person's activities and points of interest. Every query runs in a
/// transaction that sets zonedose.user_id first: the RLS policy of the tables then shows only that
/// person's rows.
/// </summary>
public sealed class AttachmentStore(ShellSettings shellSettings) : IAsyncDisposable
{
    public const int MaxPhotos = 10;
    public const int MaxPosts = 10;
    public const int MaxPhotosForEachPerson = 300;

    private readonly NpgsqlDataSource _dataSource = NpgsqlDataSource.Create(shellSettings["ConnectionString"]!);
    private readonly AccountLock _account = new(shellSettings);
    private readonly string _photos = AttachmentTables.Photos(shellSettings);
    private readonly string _posts = AttachmentTables.Posts(shellSettings);

    /// <summary>What is attached there, the oldest first; null if the person has no such activity or point.</summary>
    public Task<Attachments?> ListAsync(string userId, AttachedTo on, long id, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await using (var target = Command(conn, $"SELECT 1 FROM {Target(on)} WHERE user_id = $1 AND {Column(on)} = $2", userId, id))
            {
                if (await target.ExecuteScalarAsync(ct) is null)
                {
                    return null;
                }
            }
            var photos = new List<Photo>();
            await using (var cmd = Command(conn,
                $"SELECT photo_id, caption FROM {_photos} WHERE user_id = $1 AND {Column(on)} = $2 ORDER BY photo_id", userId, id))
            await using (var reader = await cmd.ExecuteReaderAsync(ct))
            {
                while (await reader.ReadAsync(ct))
                {
                    photos.Add(new Photo(reader.GetInt64(0), reader.IsDBNull(1) ? null : reader.GetString(1)));
                }
            }
            var posts = new List<Post>();
            await using (var cmd = Command(conn,
                $"SELECT post_id, url, title FROM {_posts} WHERE user_id = $1 AND {Column(on)} = $2 ORDER BY post_id", userId, id))
            await using (var reader = await cmd.ExecuteReaderAsync(ct))
            {
                while (await reader.ReadAsync(ct))
                {
                    posts.Add(new Post(reader.GetInt64(0), reader.GetString(1), reader.GetString(2)));
                }
            }
            return new Attachments(photos, posts);
        }, ct);

    /// <summary>Adds a photo; null if the person has no such activity or point.</summary>
    /// <exception cref="AccountDeletedException">The account no longer exists.</exception>
    /// <exception cref="TooManyAttachmentsException">There is no room for another.</exception>
    public Task<Photo?> AddPhotoAsync(
        string userId, AttachedTo on, long id, byte[] image, byte[] thumbnail, DateTimeOffset now, CancellationToken ct) =>
        AddAsync(userId, async conn =>
        {
            await RequireRoomAsync(conn, _photos, userId, on, id, MaxPhotos, "photos", ct);
            await using (var all = Command(conn, $"SELECT count(*) FROM {_photos} WHERE user_id = $1", userId))
            {
                if ((long)(await all.ExecuteScalarAsync(ct))! >= MaxPhotosForEachPerson)
                {
                    throw new TooManyAttachmentsException($"At most {MaxPhotosForEachPerson} photos for each person");
                }
            }
            await using var add = Command(conn, $"""
                INSERT INTO {_photos} (user_id, {Column(on)}, image, thumbnail, created_at)
                VALUES ($1, $2, $3, $4, $5) RETURNING photo_id
                """, userId, id, image, thumbnail, now);
            return new Photo((long)(await add.ExecuteScalarAsync(ct))!, null);
        }, ct);

    /// <summary>Adds a post; null if the person has no such activity or point.</summary>
    /// <exception cref="AccountDeletedException">The account no longer exists.</exception>
    /// <exception cref="TooManyAttachmentsException">There is no room for another.</exception>
    public Task<Post?> AddPostAsync(string userId, AttachedTo on, long id, string url, string title, DateTimeOffset now, CancellationToken ct) =>
        AddAsync(userId, async conn =>
        {
            await RequireRoomAsync(conn, _posts, userId, on, id, MaxPosts, "posts", ct);
            await using var add = Command(conn, $"""
                INSERT INTO {_posts} (user_id, {Column(on)}, url, title, created_at)
                VALUES ($1, $2, $3, $4, $5) RETURNING post_id
                """, userId, id, url, title, now);
            return new Post((long)(await add.ExecuteScalarAsync(ct))!, url, title);
        }, ct);

    /// <summary>The JPEG of a photo, large or as a thumbnail; null if the person has no such photo.</summary>
    public Task<byte[]?> ImageAsync(string userId, long photoId, bool thumbnail, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await using var cmd = Command(conn,
                $"SELECT {(thumbnail ? "thumbnail" : "image")} FROM {_photos} WHERE user_id = $1 AND photo_id = $2", userId, photoId);
            return (byte[]?)await cmd.ExecuteScalarAsync(ct);
        }, ct);

    /// <summary>Writes the caption of a photo, or takes it away; false if the person has no such photo.</summary>
    public Task<bool> CaptionAsync(string userId, long photoId, string? caption, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await using var cmd = Command(conn, $"UPDATE {_photos} SET caption = $3 WHERE user_id = $1 AND photo_id = $2", userId, photoId);
            cmd.Parameters.Add(new NpgsqlParameter { NpgsqlDbType = NpgsqlDbType.Text, Value = (object?)caption ?? DBNull.Value });
            return await cmd.ExecuteNonQueryAsync(ct) > 0;
        }, ct);

    /// <summary>Deletes a photo; false if the person has no such photo.</summary>
    public Task<bool> RemovePhotoAsync(string userId, long photoId, CancellationToken ct) =>
        RemoveAsync($"DELETE FROM {_photos} WHERE user_id = $1 AND photo_id = $2", userId, photoId, ct);

    /// <summary>Deletes a post; false if the person has no such post.</summary>
    public Task<bool> RemovePostAsync(string userId, long postId, CancellationToken ct) =>
        RemoveAsync($"DELETE FROM {_posts} WHERE user_id = $1 AND post_id = $2", userId, postId, ct);

    private Task<bool> RemoveAsync(string sql, string userId, long id, CancellationToken ct) =>
        RunAsync(userId, async conn =>
        {
            await using var cmd = Command(conn, sql, userId, id);
            return await cmd.ExecuteNonQueryAsync(ct) > 0;
        }, ct);

    /// <summary>Two requests at the same moment can pass the limit by one: it is only against runaway growth.</summary>
    private static async Task RequireRoomAsync(
        NpgsqlConnection conn, string table, string userId, AttachedTo on, long id, int most, string what, CancellationToken ct)
    {
        await using var count = Command(conn, $"SELECT count(*) FROM {table} WHERE user_id = $1 AND {Column(on)} = $2", userId, id);
        if ((long)(await count.ExecuteScalarAsync(ct))! >= most)
        {
            throw new TooManyAttachmentsException($"At most {most} {what} here");
        }
    }

    /// <summary>
    /// An insertion, with the account held. The foreign key says whether the activity or the point is
    /// there and is the person's: looking first would leave a moment for it to be deleted.
    /// </summary>
    private async Task<T?> AddAsync<T>(string userId, Func<NpgsqlConnection, Task<T>> add, CancellationToken ct) where T : class
    {
        try
        {
            return await RunAsync(userId, async conn =>
            {
                await _account.HoldAsync(conn, userId, ct);
                return await add(conn);
            }, ct);
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return null;
        }
    }

    private string Target(AttachedTo on) => on == AttachedTo.Activity ? GarminActivityTable.Name(shellSettings) : PoiTable.Name(shellSettings);

    private static string Column(AttachedTo on) => on == AttachedTo.Activity ? "activity_id" : "poi_id";

    private static NpgsqlCommand Command(NpgsqlConnection conn, string sql, params object[] values)
    {
        var cmd = new NpgsqlCommand(sql, conn);
        foreach (var value in values)
        {
            cmd.Parameters.AddWithValue(value);
        }
        return cmd;
    }

    /// <summary>One transaction as <paramref name="userId"/>.</summary>
    private async Task<T> RunAsync<T>(string userId, Func<NpgsqlConnection, Task<T>> run, CancellationToken ct)
    {
        await using var conn = await _dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await RowSecurity.SetUserAsync(conn, userId, ct);
        var result = await run(conn);
        await tx.CommitAsync(ct);
        return result;
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}
