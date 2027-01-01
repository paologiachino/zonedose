using Npgsql;
using OrchardCore.Data.Migration;
using OrchardCore.Environment.Shell;
using Zonedose.Garmin.Activities;
using Zonedose.Places;

namespace Zonedose.Attachments;

/// <summary>
/// Photos and posts of an activity or of a point of interest. Created by the migrate step (migrator
/// role, which owns the tables); the application role only reads and writes rows (decision 0002).
///
/// Personal data, so Row-Level Security like the other tables: a transaction sees only the rows of
/// the user it set, and none when it set no one.
///
/// The foreign keys include the user. They refuse to attach something to what belongs to another
/// person, and delete with the activity or the point: deleting an account deletes those, so this
/// module has no user event handler.
/// </summary>
public sealed class AttachmentMigrations(ShellSettings shellSettings) : DataMigration
{
    public async Task<int> CreateAsync()
    {
        await using var conn = new NpgsqlConnection(shellSettings["ConnectionString"]);
        await conn.OpenAsync();
        await using var tx = await conn.BeginTransactionAsync();
        // Images are compressed already: EXTERNAL does not try again at every write
        await CreateTableAsync(conn, "photos", AttachmentTables.Photos(shellSettings), "photo_id", """
            image      bytea STORAGE EXTERNAL NOT NULL,
            thumbnail  bytea STORAGE EXTERNAL NOT NULL,
            caption    text,
            """);
        await CreateTableAsync(conn, "posts", AttachmentTables.Posts(shellSettings), "post_id", """
            url        text NOT NULL,
            title      text NOT NULL,
            """);
        await tx.CommitAsync();
        return 1;
    }

    private async Task CreateTableAsync(NpgsqlConnection conn, string name, string table, string key, string columns)
    {
        await using var cmd = new NpgsqlCommand($"""
            CREATE TABLE {table} (
                {key}       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id     text NOT NULL,
                activity_id bigint,
                poi_id      bigint,
                {columns}
                created_at  timestamptz NOT NULL,
                CHECK (num_nonnulls(activity_id, poi_id) = 1),
                FOREIGN KEY (user_id, activity_id)
                    REFERENCES {GarminActivityTable.Name(shellSettings)} (user_id, activity_id) ON DELETE CASCADE,
                FOREIGN KEY (user_id, poi_id)
                    REFERENCES {PoiTable.Name(shellSettings)} (user_id, poi_id) ON DELETE CASCADE
            );
            CREATE INDEX {AttachmentTables.Index(shellSettings, name, "activity")} ON {table} (user_id, activity_id);
            CREATE INDEX {AttachmentTables.Index(shellSettings, name, "poi")} ON {table} (user_id, poi_id);
            ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
            CREATE POLICY attachment_owner ON {table}
                USING (user_id = current_setting('zonedose.user_id', true))
                WITH CHECK (user_id = current_setting('zonedose.user_id', true));
            """, conn);
        await cmd.ExecuteNonQueryAsync();
    }
}
