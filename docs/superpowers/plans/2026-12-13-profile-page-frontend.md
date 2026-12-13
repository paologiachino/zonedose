# Profile page, frontend — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/profile` holds the Garmin connection and a profile photo that the person picks, zooms, moves and saves; the sidebar shows it.

**Architecture:** The crop is plain arithmetic on image pixels (`crop.ts`), with no knowledge of the screen. A component turns pointer, wheel and keys into calls to it. Everything jsdom cannot do (decoding, canvas) sits behind one service, `PhotoFiles`, which tests replace.

**Tech Stack:** Angular 22, Tailwind 4, Vitest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-13-user-profile-photo-design.md`

**Scope:** the second of the spec's two pull requests; it needs the first (`/api/profile/photo`).

## Global Constraints

- The photo always covers the frame; zoom from 1 to 4.
- Mouse (drag, wheel), touch (one and two fingers), keyboard (arrows, `+`, `-`), slider and buttons.
- JPEG, PNG, WebP up to 20 MB, checked before opening. Only the cropped square is sent.
- Nothing is saved before "Salva". "Rimuovi" asks for confirmation and shows only with a photo.
- Interface in Italian. `/garmin` redirects to `/profile`.

## Review Focus

1. One finger lifted at the end of a pinch: the photo does not jump (Task 1).
2. Saving fails: the editor stays open with the framing as it was (Task 2).
3. The same file picked twice in a row opens twice (Task 2).
4. The photo fails to load in the sidebar, then a new one is saved: the new one shows (Task 2).
5. A very wide photo: the zoom and the edges still hold (Task 1).

---

### Task 1: Crop and editor (`src/app/features/profile/`)

- `crop.ts`: `Size {width,height}`, `Crop {zoom,x,y}` (centre in image pixels), `MIN_ZOOM`, `MAX_ZOOM`, `start(size)`, `side(size, crop)`, `move(size, crop, dx, dy)` (in frame widths), `zoomTo(size, crop, zoom, at?)` (the point of the photo at `at` stays there), `area(size, crop)`.
- `photo-files.ts`: `PhotoFiles.open(blob) -> OpenPhoto`, `.crop(photo, area) -> Blob`.
- `photo-editor.ts`: inputs `photo`, `busy`; outputs `save` (area), `cancelled`.
- [ ] Tests first for `crop.ts`, then for the editor with each kind of input. Commit.

### Task 2: Page, sidebar, redirect

- `profile.service.ts` (`googlePhoto`, `save`, `remove`, messages), `profile-photo.ts` (the card), `profile.ts` (the page), `shared/user-avatar.ts`; `SessionService.setPhotoVersion`; `GarminKey` becomes a section of the page.
- [ ] Tests first. Update every link to `/garmin`. Commit.

### Task 3: Checks

- [ ] `npm run lint`, `npm run format:check`, tests, build. README. The page in a browser on synthetic data, desktop and phone.
