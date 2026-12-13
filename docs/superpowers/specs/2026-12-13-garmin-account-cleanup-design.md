# Garmin data of a deleted account: design

Approved by Paolo on 2026-12-13.

## Goal

Deleting a user from Orchard's admin permanently deletes their Garmin data: key, activities, tracks, daily metrics and their progress, segments and passes, sharing consent. Disabling a user keeps everything. Copies stay in the backups until they expire.

## Approaches

1. **Orchard's transaction and a lock on the user (chosen).** The event handler deletes the rows in the transaction that deletes the user, so both happen or neither. Inserts first lock the user's document (`FOR KEY SHARE`), as a foreign key would.
2. A separate connection, as the profile photo did at the time (see `2026-12-13-profile-photo-cleanup-design.md`). Orchard calls the handler before its commit: if the commit fails, the user stays without their data, and until it happens a sync still sees the user and writes rows back.
3. A list of deleted users that every write checks. It needs a new table and keeps identifiers of deleted people.

## Behaviour

- A write that started before the deletion finishes first, and its rows are deleted. One that starts later waits for the outcome and is refused with `AccountDeletedException`; a sync then stops.
- If the rows cannot be deleted, the user stays too. Orchard swallows what a handler throws, so its admin can still report the user as deleted; the error is in the log and the user is still in the list.
- Tracks and passes go with their activity (`ON DELETE CASCADE`).

## Accounts deleted earlier

The application sees one user's rows at a time, so it cannot find rows without a user. A migration (`GarminOrphanMigrations`) deletes them once, in the migrate step, as the owner of the tables. It does nothing when the user table is missing or empty.

## Tests

`GarminAccountCleanupTests`. The module's tables are read from the database, so a new table that is not cleaned fails the test.
