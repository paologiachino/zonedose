# Profile photo, backend — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in person saves, reads, replaces and removes their profile photo, and can read their Google photo, through the API.

**Architecture:** Everything lives in `Zonedose.Accounts/Profile/`. One pure function turns any accepted image into a clean JPEG; a store keeps one row per person under RLS; a small client fetches the Google photo from an address kept in the server-side session.

**Tech Stack:** Orchard Core 3 / .NET 10, Npgsql, ImageSharp 3.2.0 (already pinned), xUnit v3, Bruno.

**Spec:** `docs/superpowers/specs/2026-12-13-user-profile-photo-design.md`

**Scope:** the first of the spec's two pull requests. The pages get their own plan.

## Global Constraints

- Active accounts only: 401 not signed in, 403 not active.
- Upload at most 2 MB (413); JPEG, PNG, WebP only; at most 2048 pixels a side; else 422.
- Result: 512×512 JPEG on white, no EXIF, XMP, IPTC or ICC. Received bytes are never stored.
- Google address: `https`, default port, host `lh<digits>.googleusercontent.com`; no redirects, 5 seconds, 2 MB; never logged. Failures 502.
- The address stays in the session, never in the account.
- Tests never call Google. Synthetic data only.

## Review Focus

1. A transparent PNG: transparent parts are white, not black (Task 1).
2. A truncated JPEG with a valid header: 422, never 500 (Task 1).
3. A request with no `Content-Length` over the limit: still 413 (Task 2).
4. The session is renewed after the sign-in: the Google address survives (Task 3).
5. A photo saved twice in the same instant: the version still changes (Task 2).

---

**RUN(<Class>)**, with the development database up and the `.env` of the main checkout loaded:

```bash
docker run --rm --network zonedose-dev_default -v "$PWD":/src -v zonedose-dev_nuget:/root/.nuget/packages -w /src -e "ZONEDOSE_TEST_DB_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_migrator;Password=$ZONEDOSE_MIGRATOR_PASSWORD" -e "ZONEDOSE_TEST_DB_APP_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_app;Password=$ZONEDOSE_APP_PASSWORD" mcr.microsoft.com/dotnet/sdk:10.0 sh -c "dotnet test --solution Zonedose.slnx -- --filter-class Zonedose.Web.Tests.<Class>"
```

**RUN(all)** drops the filter and puts `dotnet format Zonedose.slnx --verify-no-changes &&` first.

### Task 1: The image check

**Files:** create `Profile/ProfilePhotoImage.cs`; modify `Zonedose.Accounts.csproj` (reference `SixLabors.ImageSharp`); test `ProfilePhotoImageTests.cs`, `TestImages.cs`.

**Produces:** `static class ProfilePhotoImage` with `const int Side = 512`, `const int MaxSide = 2048`, `const int MaxBytes = 2 * 1024 * 1024`, `byte[] Square(byte[] source)` (stored photo) and `byte[] Clean(byte[] source)` (same checks and cleaning, proportions kept: for the Google photo); both throw `InvalidPhotoException`.

- [ ] Tests: `Every_accepted_format_becomes_a_512_square_jpeg` (JPEG, PNG, WebP; 300×200 in); `Metadata_with_a_gps_position_is_gone`; `Transparent_parts_become_white`; `Anything_else_is_refused` (SVG, GIF, text, empty, truncated JPEG); `Too_many_pixels_are_refused` (2049×10); `Clean_keeps_the_proportions`.
- [ ] RUN(ProfilePhotoImageTests): fails to compile. Implement. RUN: passes. Commit.

### Task 2: Store and endpoints

**Files:** create `Profile/ProfilePhotoTable.cs`, `ProfilePhotoMigrations.cs`, `ProfilePhotoStore.cs`, `ProfilePhotoCleanup.cs`, `Controllers/ProfilePhotoController.cs`, `bruno/profile/*.yml`; modify `Startup.cs`, `ApiControllerBase.cs`, `AuthController.cs`; test `ProfilePhotoTests.cs`.

**Produces:** `ProfilePhotoStore`: `GetAsync(userId, ct) -> ProfilePhoto?`, `GetVersionAsync(userId, ct) -> string?`, `SetAsync(userId, image, ct) -> string` (version, random), `DeleteAsync(userId, ct) -> bool`. `GET /api/auth/me` gains `photo_version`.

- [ ] Tests: `Only_active_users_reach_the_photo`; `A_person_saves_reads_replaces_and_removes_the_photo` (versions differ with the clock still; `me` follows); `The_photo_is_private_and_revalidated` (`nosniff`, `private, no-cache`, `ETag`, 304 with `If-None-Match`); `A_file_that_is_not_a_photo_is_refused` (422, earlier photo kept); `Too_many_bytes_are_refused` (with and without `Content-Length`); `The_app_role_sees_only_the_photo_of_the_user_set_in_the_transaction`; `Deleting_the_account_deletes_the_photo`.
- [ ] RUN fails; implement; RUN(ProfilePhotoTests), RUN(BrunoCollectionTests) pass. Commit.

### Task 3: The Google photo

**Files:** create `Profile/GooglePhoto.cs` (client, options, address rule), `bruno/profile/get-google-photo.yml`; modify `Startup.cs`, `AuthController.cs`, `ProfilePhotoController.cs`, `FakeGoogle.cs`, `OrchardFixture.cs`; test `GooglePhotoTests.cs`.

**Produces:** `GooglePhotoAddress.Parse(string?) -> Uri?` (applies the host rule and asks for 512 pixels); `GooglePhotoClient.FetchAsync(Uri, ct) -> byte[]`, throws `GooglePhotoUnavailableException`; `GooglePhotoOptions { Handler, Timeout }`.

- [ ] Tests: `Only_googles_photo_hosts_are_accepted` (plain http, other port, user info, `evil.googleusercontent.com`, `1.2.3.4.bc.googleusercontent.com`, `lh3.googleusercontent.com.example.test` refused); `The_google_photo_is_returned_and_not_saved` (`no-store`, `nosniff`); `Without_a_google_photo_the_answer_is_404`; `A_failure_at_google_is_502` (redirect, too large, not an image, slow); `The_address_survives_a_session_renewal`; `The_address_is_never_logged`.
- [ ] RUN fails; implement; RUN passes. Commit.

### Task 4: Documentation and full check

- [ ] Update `docs/google-oauth.md`, `docs/operations.md`. RUN(all). Build the image and run `scripts/smoke-test-image.sh`. Commit, push, pull request to `staging`.
