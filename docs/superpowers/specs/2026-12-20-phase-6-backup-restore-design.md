# Phase 6: first backup and restore drill (design)

Date: 2026-12-20. Status: done (2026-12-20). The drill passed on the first try: no `pg_restore` errors, identical counts in all 28 tables, the same 9 RLS policies, no pending migration, session and Garmin key still valid. Unlike this design assumed, the site held real data rather than synthetic data; the fresh backup and the safety copies covered that.

This document keeps the method and the outcome. The commands, which depend on the server, are in the owner's infrastructure repository (private).

## Intent

Prove that Zonedose comes back whole from its backup, **before** the site is relied on for real data ([operations](../../operations.md), "Backup"). Until now no backup of it had been taken or restored.

## Goals

1. The server's backup runs every night, to another machine, and includes the database dump and App_Data.
2. One full drill on the live site: Zonedose's data is lost and then rebuilt **from the backup only**. Afterwards it works as before:
   - same row counts;
   - an existing browser session still valid (data protection keys restored);
   - the saved Garmin key still decrypts (a manual sync succeeds);
   - activities and tracks open.
3. The verified commands are written down with the infrastructure, and the Zonedose plan records phase 6's points with their dates.

## Non-goals

- An off-site copy: a later step.
- Whether a separate staging environment is needed: a separate decision.
- A drill on a copy that leaves the live site untouched, repeatable with real data: later.
- Any change to the Zonedose code.

## Anti-goals

- Proving the restore from a dump still on the server instead of from the backup: that would not test the backup.
- Losing the current state with no way back if the drill fails.

## Approaches considered

| Approach | Trade-off |
| --- | --- |
| **Drill on the live site** (chosen by the owner) | The most faithful test: same host, same Google client, same cookies. The site is down for a few minutes, and it needs safety copies. |
| Drill on a copy (scratch database and folder, a throwaway Orchard) | It leaves the site untouched and can be repeated with real data. It is more work, and Google sign-in cannot be tested (different host). |

## The drill

1. **Baseline.** Pause the automatic deploys and stop the application, so that the hourly sync writes nothing in between. Count the rows of every table and the RLS policies, as superuser (RLS hides rows from the other roles). Keep a browser signed in.
2. **Fresh backup** of the database and App_Data.
3. **Simulate the loss, with a safety net.** Stop the stack, make a cold copy of the database volume, move App_Data aside, then remove the volume.
4. **Restore App_Data** from the backup, owned by the image's user (uid 1654) and closed to the others: otherwise the application cannot read the data protection keys.
5. **Restore the database.** An empty volume runs the init script, which creates the roles, the empty database and PostGIS. Then `pg_restore` the dump: grants, default privileges and RLS policies come from it. The only acceptable errors are "already exists" ones on the `postgis` extension and the `public` schema.
6. **Start** everything: the migrate step should find nothing pending.
7. **Checks.** Same row counts and policies; the browser still signed in; the Garmin key saved and a manual sync that succeeds; an activity with its map; `/api/health` answers ok.
8. **Back to normal.** Start the deploys again. Remove the safety copies a few days later, once the site has worked normally since.

If a check fails, stop and put back the safety copies. Then find the cause before trying again.
