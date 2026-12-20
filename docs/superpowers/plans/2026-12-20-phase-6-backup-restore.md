# Phase 6: first backup and restore drill, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the homelab backup every night to the NAS. Then prove once, on the live site, that Zonedose comes back whole from restic alone.

**Architecture:** No Zonedose code changes. The owner runs every DSM step, every `sudo` command and every Docker command on the server (as `paul`, in `/opt/homelab`). Claude prepares each step and checks the result read-only over SSH (`ssh homelab`). The outcome is written down in two documentation PRs: one in `homelab`, one in `zonedose` followed by its sync PR to `staging`.

**Tech Stack:** restic, NFS on the Synology DS216j, Docker Compose (stack `zonedose`), PostGIS 17 (`pg_dump` custom format, `pg_restore`), systemd timers.

**Spec:** `docs/superpowers/specs/2026-12-20-phase-6-backup-restore-design.md`

## Global Constraints

- The restore comes **from restic only**, never from the local files in `/opt/backups`.
- Database and App_Data are always restored together.
- Keep a safety copy of the database volume and of App_Data until the site has worked normally for a few days after the drill.
- `deploy-on-main.timer` stays stopped from the start of the drill until the checks pass.
- Secrets (restic password, `.env` values) never appear in chat, commits or PRs.
- Everything published on GitHub is in English. Commit prefixes are `docs:` and `fix:`.
- The site holds synthetic data only. This drill is allowed only while that is true.

## Review Focus

- **The hourly sync writes rows between the count and the dump.** Stop `web` before the baseline, so the counts and the dump describe the same state.
- **`pg_restore` reports objects that already exist.** The init script has already created the `postgis` extension and the owner and grants of `public`. Only "already exists" errors on those objects are acceptable. Any other error stops the drill.
- **Ownership of the restored App_Data.** It must be `1654:1654`, mode `700`, as before. Otherwise web cannot read the data protection keys, and sessions and the Garmin key are lost.
- **The deploy timer fires during the drill.** It is stopped in Task 2 and started again only in Task 4.
- **A check fails halfway.** The rollback in Task 3 puts the safety copies back before anything else is tried.

---

### Task 1: backup on the NAS (homelab chapter 6)

**Files:** none in Git. On the server: `host/nfs.env`, `host/backup.env` and `/etc/homelab/restic-password`.

**Interfaces:**
- Produces: a restic repository at `/mnt/nas/backup/restic`, a working `backup.timer`, and a first snapshot that holds `/opt/backups/zonedose/<stamp>/zonedose_prod.dump` and `/opt/appdata/zonedose/app-data`.

- [ ] **Step 1 (owner, DSM): create the share.** Create the shared folder `homelab-backup`. Under NFS permissions, set host `192.168.1.210`, Read/Write, "Map all users to admin", security `sys`. Note the mount path (expected: `/volume1/homelab-backup`).
- [ ] **Step 2 (owner): mount it.** Add the line `backup /volume1/homelab-backup rw` to `host/nfs.env`, then run:

```bash
sudo ./scripts/setup-nfs.sh
```

Expected: `OK /mnt/nas/backup`, with the other shares still `OK`.

- [ ] **Step 3 (Claude): check the mount.** Run `ssh homelab 'mount | grep /mnt/nas/backup; df -h /mnt/nas/backup'`. Expected: an NFS mount from `192.168.1.200`.
- [ ] **Step 4 (owner): initialize restic.**

```bash
cp host/backup.env.example host/backup.env
```

```bash
sudo ./scripts/backup.sh init
```

Then copy `/etc/homelab/restic-password` into the password manager.

- [ ] **Step 5 (owner): first backup.**

```bash
sudo ./scripts/backup.sh run
```

```bash
sudo ./scripts/backup.sh snapshots
```

Expected: one snapshot, and the run log mentions "Dumping Zonedose PostGIS".

- [ ] **Step 6 (Claude): check the snapshot contents.** Run `ssh homelab 'ls /opt/backups/zonedose/*/'`. Expected: `zonedose_prod.dump` and `globals.sql`. The owner runs `sudo ./scripts/backup.sh ls latest /opt/appdata/zonedose/app-data | head`. Expected: `tenants.json` and the tenant folders.
- [ ] **Step 7 (owner): enable the timer.**

```bash
sudo cp systemd/backup.* /etc/systemd/system/
```

```bash
sudo systemctl daemon-reload
```

```bash
sudo systemctl enable --now backup.timer
```

- [ ] **Step 8 (Claude): check the timer.** Run `ssh homelab 'systemctl list-timers backup.timer --no-pager'`. Expected: the next run at 04:00. If something in steps 1 to 7 did not work as chapter 6 says, note it for Task 5.

### Task 2: prepare the drill

**Interfaces:**
- Consumes: the repository and timer from Task 1.
- Produces: `/tmp/zonedose-counts-before.txt`, the drill's snapshot id (`<ID>`) and dump stamp (`<STAMP>`), and the safety copies `/opt/zonedose-drill/db_data` and `/opt/appdata/zonedose/app-data.before-restore`.

- [ ] **Step 1 (owner, browser): record the starting state.** Sign in on `https://zonedose.lacrete.casa`. Keep the tab open. Note what `/api/garmin/key` reports and the time of its last sync.
- [ ] **Step 2 (owner): pause deploys and stop the application.**

```bash
sudo systemctl stop deploy-on-main.timer
```

```bash
cd /opt/homelab/stacks/zonedose && docker compose stop web frontend
```

- [ ] **Step 3 (owner): baseline row counts.** These are exact counts of every table in `public`, read as superuser, which bypasses RLS:

```bash
docker exec zonedose-db psql -U postgres -d zonedose_prod -tA -F ' ' -c "SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1" > /tmp/zonedose-counts-before.txt
```

Then count the RLS policies:

```bash
docker exec zonedose-db psql -U postgres -d zonedose_prod -tAc "SELECT count(*) FROM pg_policies" > /tmp/zonedose-policies-before.txt
```

Expected: one line per table, with `zonedose_garmin_activities`, `zonedose_garmin_tracks` and the others at their usual counts, and a policy count above zero.

- [ ] **Step 4 (owner): fresh backup.**

```bash
cd /opt/homelab && sudo ./scripts/backup.sh run
```

```bash
sudo ./scripts/backup.sh snapshots --latest 1
```

Note the snapshot id as `<ID>`, and the newest folder in `/opt/backups/zonedose/` as `<STAMP>`.

- [ ] **Step 5 (owner): stop the stack and make the safety copies.**

```bash
cd /opt/homelab/stacks/zonedose && docker compose down
```

```bash
sudo mkdir -p /opt/zonedose-drill && sudo cp -a /var/lib/docker/volumes/zonedose_db_data/_data /opt/zonedose-drill/db_data
```

```bash
sudo mv /opt/appdata/zonedose/app-data /opt/appdata/zonedose/app-data.before-restore
```

- [ ] **Step 6 (Claude): check the safety copies.** Run `ssh homelab 'ls -ld /opt/zonedose-drill/db_data /opt/appdata/zonedose/app-data.before-restore'`. Expected: both present, the copy of the volume with `PG_VERSION` inside.

### Task 3: simulate the loss and restore from restic

**Interfaces:**
- Consumes: `<ID>`, `<STAMP>` and `/tmp/zonedose-counts-before.txt` from Task 2.
- Produces: `zonedose_prod` and App_Data rebuilt from the snapshot, and `/tmp/zonedose-counts-after.txt`, identical to the baseline.

- [ ] **Step 1 (owner): remove the database volume.**

```bash
docker volume rm zonedose_db_data
```

- [ ] **Step 2 (owner): restore from restic.**

```bash
cd /opt/homelab && sudo ./scripts/backup.sh restore <ID> --target /tmp/zonedose-restore --include /opt/backups/zonedose --include /opt/appdata/zonedose/app-data
```

- [ ] **Step 3 (owner): put App_Data back.**

```bash
sudo cp -a /tmp/zonedose-restore/opt/appdata/zonedose/app-data /opt/appdata/zonedose/app-data
```

```bash
sudo stat -c '%u:%g %a' /opt/appdata/zonedose/app-data
```

Expected: `1654:1654 700`.

- [ ] **Step 4 (owner): new empty database.** The empty volume makes `postgres-init/20_zonedose.sh` create the roles, the database, PostGIS and the default privileges:

```bash
cd /opt/homelab/stacks/zonedose && docker compose up -d --wait db
```

- [ ] **Step 5 (owner): load the dump.**

```bash
sudo cat /tmp/zonedose-restore/opt/backups/zonedose/<STAMP>/zonedose_prod.dump | docker exec -i zonedose-db pg_restore -U postgres -d zonedose_prod 2> /tmp/zonedose-restore-errors.txt; tail -5 /tmp/zonedose-restore-errors.txt
```

Expected: either no output, or only "already exists" errors about the `postgis` extension or the `public` schema, ending with "errors ignored on restore: N". Any other error: go to Step 8.

- [ ] **Step 6 (owner): compare the counts.**

```bash
docker exec zonedose-db psql -U postgres -d zonedose_prod -tA -F ' ' -c "SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1" > /tmp/zonedose-counts-after.txt && diff /tmp/zonedose-counts-before.txt /tmp/zonedose-counts-after.txt && echo SAME
```

Expected: `SAME`. Any difference: go to Step 8.

- [ ] **Step 7 (owner): check that RLS came back.**

```bash
docker exec zonedose-db psql -U postgres -d zonedose_prod -tAc "SELECT count(*) FROM pg_policies" | diff /tmp/zonedose-policies-before.txt - && echo SAME
```

Expected: `SAME`. Any difference: go to Step 8.

- [ ] **Step 8 (only if a step of Task 3 or 4 fails): roll back.**

```bash
cd /opt/homelab/stacks/zonedose && docker compose down && docker volume rm zonedose_db_data && docker compose create db
```

```bash
sudo cp -a /opt/zonedose-drill/db_data/. /var/lib/docker/volumes/zonedose_db_data/_data/
```

```bash
sudo rm -rf /opt/appdata/zonedose/app-data && sudo mv /opt/appdata/zonedose/app-data.before-restore /opt/appdata/zonedose/app-data
```

```bash
docker compose up -d && sudo systemctl start deploy-on-main.timer
```

Stop here. Find the cause before trying again.

### Task 4: start and check the site

**Interfaces:**
- Consumes: the restored database and App_Data from Task 3.
- Produces: the drill's outcome (pass or fail, with what happened), for Tasks 5 and 6.

- [ ] **Step 1 (owner): start everything.**

```bash
cd /opt/homelab/stacks/zonedose && docker compose up -d
```

```bash
docker compose ps -a
```

Expected: `zonedose-migrate` exited with 0, and `zonedose-web` is healthy.

- [ ] **Step 2 (Claude): check the API.**

```bash
curl -s https://zonedose.lacrete.casa/api/health
```

Expected: `{"status":"ok"}`. Also run `ssh homelab 'docker logs zonedose-migrate 2>&1 | tail -20'`: no pending migration was applied.

- [ ] **Step 3 (owner, browser): functional checks.** In the tab left open in Task 2:
  - reload the page: still signed in, with no new Google sign-in;
  - `/api/garmin/key` reports the key as saved;
  - on `/garmin`, a manual sync succeeds;
  - an activity opens with its map and charts;
  - a segment page opens.

  Any failure: go to Task 3, Step 8.
- [ ] **Step 4 (owner): back to normal.**

```bash
sudo systemctl start deploy-on-main.timer
```

```bash
sudo rm -rf /tmp/zonedose-restore /tmp/zonedose-counts-before.txt /tmp/zonedose-counts-after.txt /tmp/zonedose-policies-before.txt /tmp/zonedose-restore-errors.txt
```

- [ ] **Step 5 (owner, a few days later, if the site works normally):** remove the safety copies.

```bash
sudo rm -rf /opt/zonedose-drill /opt/appdata/zonedose/app-data.before-restore
```

### Task 5: homelab PR

**Files:**
- Modify: `docs/16-zonedose.md`: add 16.4.1 "Restore drill", with the commands of Tasks 2 to 4 as they actually ran. Tick the items of 16.5 and of the final checklist that are now true, the Google client included. Add a troubleshooting row for any problem met.
- Modify: `docs/06-backup.md`: fix any command that did not work as written in Task 1. Leave it unchanged if all worked.

- [ ] **Step 1:** in a clone of `paologiachino/homelab`, create the branch `docs/zonedose-restore-drill` from `main`, and edit the files above.
- [ ] **Step 2:** commit (`docs: Zonedose restore drill, verified on the server`, plus `fix:` commits for any broken command), push, and open the PR to `main`, described in English with what was tested on the server and when.

### Task 6: Zonedose PR and sync

**Files:**
- Modify: `docs/orchard-migration-plan.md`, phase 6:
  - "Still open" loses the Google client (done: the date it was set up, or 2026-12-20 as the date it was verified) and the restore test (done: the drill's date, with a link to homelab 16.4.1);
  - the staging question stays open.
- Modify: `docs/operations.md`, "Backup": replace "A restore of both together is tested once before the site holds real data." with the date of the passed drill.
- Modify: `docs/superpowers/specs/2026-12-20-phase-6-backup-restore-design.md`: "Status: proposed" becomes "Status: done (<date>)".
- Include: this plan.

- [ ] **Step 1:** on the branch `docs/phase-6-restore-drill` (worktree `../zonedose-phase-6`), edit the files above and commit (`docs: phase 6 backup and restore test done`).
- [ ] **Step 2:** check the Markdown renders: the links resolve to existing files, with `git grep -n "16-zonedose.md\|phase-6-backup-restore"`.
- [ ] **Step 3:** push, open the PR to `main`, and once Paolo has merged it, open the sync PR from `main` to `staging`.
