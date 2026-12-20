# Phase 6: first backup and restore drill (design)

Date: 2026-12-20. Status: done (2026-12-20). The drill passed on the first try: no `pg_restore` errors, identical counts in all 28 tables, the same 9 RLS policies, no pending migration, session and Garmin key still valid. Unlike this design assumed, the site held the owner's own Garmin data rather than synthetic data; the fresh snapshot and the safety copies covered that.

## Intent

Phase 6 has three open points: the Google OAuth client of the homelab, a restore test of the database and App_Data together, and whether a separate staging environment is needed. A read-only check on the server (2026-12-20) found:

- **Google client**: already configured. `https://zonedose.lacrete.casa/api/auth/google/login` redirects to Google with the homelab redirect URI. Only the documents still call it open.
- **Backup**: not running on the homelab at all. There is no `host/backup.env`, no backup timer and no cron job. `/mnt/nas/backup` is not mounted, `host/nfs.env` has no `backup` line, `/opt/backups/zonedose` does not exist and `/opt/backups/postgres` has been empty since 2026-10-24. restic is installed. So there is nothing to restore yet, for Zonedose or for the other homelab services.
- **Staging**: still undecided. It is a separate decision, after this one.

The restore must be proven **before** the site holds real data (`docs/operations.md`, "Backup"). While the data is synthetic, the drill can run on the live site: that is the only place that proves the backup restores the site as it runs.

## Goals

1. The homelab backup runs every night to the NAS, as homelab chapter 6 describes, and includes the Zonedose dump and App_Data.
2. One full drill on the live site: Zonedose's data is lost and then rebuilt **from restic only**. Afterwards it works as before:
   - same row counts;
   - an existing browser session still valid (data protection keys restored);
   - the saved Garmin key still decrypts (a manual sync succeeds);
   - activities and tracks open.
3. The verified commands are written in homelab chapter 16, and the Zonedose plan records phase 6's points with their dates.

## Non-goals

- An off-site copy (Cloudflare R2): a later step, already allowed by `backup.env`.
- The staging decision.
- A drill on a copy that leaves the live site untouched, repeatable with real data: a later section of chapter 16.
- Any change to the Zonedose code.

## Anti-goals

- Proving the restore from the local dump in `/opt/backups` instead of from restic: that would not test the backup.
- Losing the current state with no way back if the drill fails.

## Approaches considered

| Approach | Trade-off |
| --- | --- |
| **Drill on the live site** (chosen by the owner) | The most faithful test: same host, same Google client, same cookies. It works only while the data is synthetic, and the site is down for a few minutes. |
| Drill on a copy (scratch database and folder, a throwaway Orchard) | It leaves the site untouched and can be repeated with real data. It is more work, and Google sign-in cannot be tested (different host). It comes later as the twice-yearly drill. |

## Step 1: backup on the NAS (the owner, homelab chapter 6)

The owner runs these steps: the DSM steps, and the commands that need `sudo`. After each step Claude checks the result on the server, read-only.

1. **6.1:** create the shared folder `homelab-backup` on the Synology, with NFS read/write for `192.168.1.210` only.
2. **6.2:** add `backup /volume1/homelab-backup rw` to `host/nfs.env`, then run `sudo ./scripts/setup-nfs.sh` (expect `OK /mnt/nas/backup`).
3. **6.3:** run `cp host/backup.env.example host/backup.env` (the defaults suit the NAS), then `sudo ./scripts/backup.sh init`. Copy `/etc/homelab/restic-password` into the password manager.
4. **6.4:** run `sudo ./scripts/backup.sh run` and `snapshots`, then enable `backup.timer`.

Done when a snapshot holds `/opt/backups/zonedose/<date>/zonedose_prod.dump` and `/opt/appdata/zonedose/app-data`.

## Step 2: the drill on the live site

The owner runs the commands. Claude prepares them in advance and checks each step. The order:

1. **Baseline.** Count the rows of the main tables in `zonedose_prod`: users, activities, tracks, daily metrics, segments, passes and the Garmin key, read as `postgres` in `zonedose-db`. In the browser, stay signed in on the site, and note the Garmin key status and the time of the last sync.
2. **Pause deploys.** Run `sudo systemctl stop deploy-on-main.timer`, so that no deploy starts halfway through.
3. **Fresh backup.** Run `sudo ./scripts/backup.sh run`, and note the snapshot id.
4. **Simulate the loss, with a safety net.** Run `docker compose down` for the Zonedose stack. Then make a cold copy of the database volume and move App_Data aside (`app-data.before-restore`). Then remove the volume `zonedose_db_data` and leave App_Data empty.
5. **Restore from restic.** Run `backup.sh restore <id> --target /tmp/zonedose-restore`, including only `/opt/backups/zonedose` and `/opt/appdata/zonedose`.
6. **App_Data.** Copy the restored `app-data` into place, owned by the image's user (uid 1654).
7. **Database.** Start `db` alone: the empty volume runs `postgres-init`, which creates the roles and the empty database with the passwords of `.env`. Then `pg_restore` the dump into `zonedose_prod`. Grants, default privileges and RLS policies come from the dump. `globals.sql` is kept as a reference only, since the init script makes the roles.
8. **Start.** Run `docker compose up -d`. migrate should find nothing pending, then web and frontend start.
9. **Checks.**
   - The row counts match the baseline.
   - The browser session is still signed in, with no new sign-in.
   - `/api/garmin/key` shows the key saved, and a manual sync succeeds.
   - An activity and its map open.
   - `/api/health` answers ok.
10. **Back to normal.** Restart `deploy-on-main.timer` and remove `/tmp/zonedose-restore`. Remove the safety copies a few days later, once the site has worked normally since.

If a check fails, stop and put back the safety copies (volume and App_Data). Then find the cause before trying again. What went wrong goes into chapter 16's troubleshooting table.

## Outcome in the repositories

- **homelab** (one PR): chapter 16 gets the verified drill as a subsection of 16.4. The step 6 and step 16 checklists are ticked where true, and fixes are made where a command did not work as written.
- **zonedose** (one PR, then the sync PR to `staging`):
  - phase 6 in `docs/orchard-migration-plan.md`: the Google client and the restore test done, with dates;
  - the "Backup" sentence in `docs/operations.md`: when the restore was tested;
  - this design.

## Left to the builder

- The exact table list and the SQL for the baseline (the current table names of the modules).
- Whether the volume copy is a `cp -a` of the Docker volume folder or a `docker run` with both volumes mounted.
