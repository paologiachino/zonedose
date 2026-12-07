using Npgsql;

namespace Zonedose.Garmin;

/// <summary>The user the RLS policies of the module's tables let a transaction see.</summary>
internal static class RowSecurity
{
    /// <summary>
    /// set_config(..., true) is SET LOCAL: it ends with the transaction, so a
    /// pooled connection never carries one user's id into another request.
    /// </summary>
    public static async Task SetUserAsync(NpgsqlConnection conn, string userId, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("SELECT set_config('zonedose.user_id', $1, true)", conn);
        cmd.Parameters.AddWithValue(userId);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
