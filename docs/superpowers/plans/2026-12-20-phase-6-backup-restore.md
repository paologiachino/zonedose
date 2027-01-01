# Phase 6: first backup and restore drill, implementation plan

Status: done (2026-12-20). The step-by-step commands depend on the server and are in the owner's infrastructure repository (private); this page keeps what matters for Zonedose.

**Goal:** Run the server's backup every night. Then prove once, on the live site, that Zonedose comes back whole from the backup alone.

**Architecture:** No Zonedose code changes. The owner runs every command on the server; Claude prepares each step and checks the result, read-only.

**Spec:** `docs/superpowers/specs/2026-12-20-phase-6-backup-restore-design.md`

## Global Constraints

- The restore comes **from the backup only**, never from dumps still on the server.
- Database and App_Data are always restored together.
- Keep a safety copy of the database volume and of App_Data until the site has worked normally for a few days after the drill.
- Automatic deploys stay stopped from the start of the drill until the checks pass.
- Secrets never appear in chat, commits or PRs.

## Review Focus

- **The hourly sync writes rows between the count and the dump.** Stop `web` before the baseline, so the counts and the dump describe the same state.
- **`pg_restore` reports objects that already exist.** The init script has already created the `postgis` extension and the owner and grants of `public`. Only "already exists" errors on those objects are acceptable. Any other error stops the drill.
- **Ownership of the restored App_Data.** It must be `1654:1654`, mode `700`, as before. Otherwise web cannot read the data protection keys, and sessions and the Garmin key are lost.
- **A deploy starts during the drill.** Deploys are stopped first and started again last.
- **A check fails halfway.** The safety copies go back before anything else is tried.

## Tasks

- [x] **1. Backup:** every night, with a first copy that holds the database dump and App_Data.
- [x] **2. Prepare the drill:** pause deploys, stop the application, count rows and policies, fresh backup, safety copies.
- [x] **3. Simulate the loss and restore:** remove the database volume, restore App_Data and the database from the backup, compare counts and policies.
- [x] **4. Start and check the site:** migrate step with nothing pending, `/api/health`, session, Garmin key, a manual sync, an activity and a segment.
- [x] **5. Write it down:** the verified commands with the infrastructure; here, phase 6 of `docs/orchard-migration-plan.md` and "Backup" in `docs/operations.md`.
