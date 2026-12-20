# UI restyle PR 5: profile, Garmin and admin — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The profile page (photo card, Garmin card, Garmin key form, sharing card) and the user administration page use the "Notte e corallo" pieces, and no internal page keeps a `slate-*`, `indigo-*`, `gray-*`, `red-*`, `green-*` or `amber-*` class.

**Architecture:** No new components. The pages take `app-card` (`shared/ui/card.ts`) and the class helpers in `shared/ui/ui-classes.ts` (`button`, `badge`, `chip`, `INPUT`, `LINK`, `ALERT`), plus two new helpers for the status boxes the pages already show: `NOTICE` (a success line) and `WARNING` (a pearl box). Same copy, same behaviour, same tests of behaviour.

**Tech Stack:** Angular 22 (standalone, signals), Tailwind v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-ui-restyle-pages-design.md` (sections "Pages" 7–9, "Phone", "Constraints"; errors: "white card, red text `#b42318`, border `#f1c4bf`").

## Global Constraints

- Buttons in three roles: primary (navy), secondary (white with `line` border), danger (white, `danger` text, `danger-line` border) — `button(role)`.
- Errors: `ALERT` (white, `danger` text, `danger-line` border). Success: `NOTICE` (`rounded-2xl border border-hairline bg-white px-4 py-3 text-sm text-ok`, as on the segment pages). Warnings (Garmin key rejected, last sync failed): `WARNING` (`rounded-2xl bg-pearl px-4 py-3 text-sm text-navy`, as the recovery missing-key box).
- Headings: page `h1` from `PageHeader`; section `h2` `text-[22px] font-bold`; card `h3` `text-lg font-bold`. Secondary text `text-muted`.
- Profile cards up to 760 px wide: `main` `mx-auto flex max-w-[760px] flex-col gap-6 px-3.5 py-6 sm:px-6 md:px-10`.
- No white text on coral; no text cut with an ellipsis (the admin email loses `truncate`, gains `wrap-anywhere`). Copy as today. Italian copy, English code. Tests never call the backend. Lint, Prettier, Vitest, build green. No new dependencies.
- Phone: no sideways scroll at 375 px; button rows wrap.

## Review Focus

1. **A very long email or display name** (no spaces): wraps inside the card on the profile and on the admin row, never cut and never pushing the page sideways. Tests in Task 2 and Task 5 (`wrap-anywhere`, no `truncate`).
2. **Garmin key rejected and last sync failed at once**: only the rejection warning shows (today's precedence), now as `WARNING`. Test in Task 3.
3. **Replacing the key while connected**: status card and form both show; "Sostituisci chiave" hides; "Annulla" is secondary. Test in Task 3.
4. **Consent not yet given**: the pearl explanation, the checkbox and the primary "Salva"; no radios, no danger button. Test in Task 4.
5. **Admin filter**: the chosen status is a navy chip with `aria-current="page"`; the pending badge in the menu stays coral with navy text. Test in Task 5.

---

### Task 1: Status boxes and the chart fallback

**Files:**
- Modify: `frontend/src/app/shared/ui/ui-classes.ts`, `frontend/src/app/shared/charts/chart.ts`
- Test: `frontend/src/app/shared/ui/ui-classes.spec.ts`, `frontend/src/app/shared/charts/chart.spec.ts`

**Interfaces:**
- Produces: `export const NOTICE: string` and `export const WARNING: string` in `ui-classes.ts`, values as in Global Constraints.

- [ ] **Step 1: Write the failing tests** — `ui-classes.spec.ts` "styles a success line and a warning box": `NOTICE` contains `text-ok` and `border-hairline`; `WARNING` contains `bg-pearl` and `text-navy`; neither contains `green-`, `amber-`. `chart.spec.ts` "says in words what a chart shows when it cannot be drawn, in muted text": the fallback `p` has `text-muted`, no `slate-`.
- [ ] **Step 2: Run them and watch them fail** — `cd frontend && npm test -- --watch=false --include src/app/shared`.
- [ ] **Step 3: Implement** the two constants; the chart fallback `text-sm text-muted`.
- [ ] **Step 4: Run them and watch them pass.**
- [ ] **Step 5: Commit** — `feat: shared success and warning boxes; chart fallback in muted text`

### Task 2: Profile page and photo card

**Files:**
- Modify: `frontend/src/app/features/profile/profile.ts`, `profile-photo.ts`, `photo-editor.ts`
- Test: `profile-photo.spec.ts`, `photo-editor.spec.ts`; create `frontend/src/app/features/profile/profile.spec.ts`

**Interfaces:**
- Consumes: `NOTICE` (Task 1), `Card`, `button`, `ALERT`.

- [ ] **Step 1: Write the failing tests**
  - `profile.spec.ts` "lays the profile out in cards up to 760 px": `main` has `max-w-[760px]` and `px-3.5`; `app-profile-photo` and `app-garmin-key` are there (stub `GarminService`/`ProfileService` as the other specs do).
  - `profile-photo.spec.ts` "shows the photo in a card with the three buttons in their roles": the section sits in `app-card`; "Scegli dal PC" and "Usa foto Google" carry `border-line` (secondary), "Rimuovi" `text-danger`; the avatar has `ring-pearl`; the email has `text-muted` and `wrap-anywhere`; the error box has `border-danger-line`; the success box `text-ok`; no `red-`, `green-`, `font-display`.
  - `photo-editor.spec.ts` "frames the photo with a secondary cancel and a primary save": "Annulla" `border-line`, "Salva" `bg-navy`; the circle `ring-line`.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/profile`.
- [ ] **Step 3: Implement** — `profile.ts`: `main` per Global Constraints. Photo card: `<app-card>` wrapping the existing `section aria-label="Foto profilo"`; avatar `class="h-24 w-24 text-4xl ring-4 ring-pearl"`; name `text-lg font-bold`; email `text-sm text-muted`; the three buttons `button('secondary')`, `button('secondary')`, `button('danger')`; note `text-xs text-muted`. Editor: circle `ring-2 ring-line`, buttons `button('secondary')` and `button('primary')`, hint `text-muted`.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: profile in cards up to 760 px, photo buttons in their roles`

### Task 3: Garmin card and key form

**Files:**
- Modify: `frontend/src/app/features/garmin/garmin-key.html`, `garmin-key.ts`
- Test: `garmin-key.spec.ts`

**Interfaces:**
- Consumes: `NOTICE`, `WARNING` (Task 1), `Card`, `button`, `INPUT`, `LINK`, `ALERT`.
- Produces: `protected readonly ui` in `GarminKey` (the class strings the template uses).

- [ ] **Step 1: Write the failing tests**
  - "shows the connection in a card with a green status and the three buttons in their roles": `h2` "Garmin" `text-[22px] font-bold`; status card is an `app-card`; "Collegato" `text-ok` beside a `bg-ok` dot (`aria-hidden`); "Sincronizza ora" `bg-navy`, "Sostituisci chiave" `border-line`, "Scollega" `text-danger`; "Vai alle attività" `text-coral-deep`.
  - "shows only the rejection when the key was refused and the last sync failed": both flags set → one `bg-pearl` box, the rejection copy, not the failed-sync copy.
  - "opens the key form in a card with the shared input": not connected → `app-card` with `h3` `text-lg font-bold`; input `border-line`; "Salva chiave" `bg-navy`; Garmin link `text-coral-deep`; connected and replacing → "Annulla" `border-line`, "Sostituisci chiave" absent.
  - "keeps no old colours": component HTML has no `slate-|indigo-|red-|green-|amber-|font-display`.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/garmin/garmin-key.spec.ts`.
- [ ] **Step 3: Implement** — `h2` per Global Constraints; error `ALERT`, success `NOTICE`; status `<app-card>` with `flex flex-col gap-3` content; dot `inline-block h-2.5 w-2.5 rounded-full bg-ok`; warnings `WARNING`; buttons by role; form `<app-card>`; steps list `text-muted`; input `INPUT` plus `min-w-0 flex-1`; loading `text-muted`.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: Garmin card and key form with the shared pieces`

### Task 4: Sharing card

**Files:**
- Modify: `frontend/src/app/features/garmin/garmin-sharing.html`, `garmin-sharing.ts`
- Test: `garmin-sharing.spec.ts`

**Interfaces:**
- Consumes: `NOTICE`, `Card`, `button`, `ALERT`.

- [ ] **Step 1: Write the failing tests**
  - "explains the sharing in a pearl box inside a card": the host's card is `app-card`; `h3` `text-lg font-bold`; the long explanation sits in a `bg-pearl` box.
  - "asks for consent with a navy checkbox and a primary save": no consent → checkbox `accent-navy`, "Salva" `bg-navy`; no radios, no "Ritira il consenso".
  - "after consent: navy radios, a secondary publish and a danger withdraw": radios `accent-navy`; consent date `text-ok`; "Rendi pubbliche…" `border-line`; "Ritira il consenso" `text-danger`.
  - "keeps no old colours" as in Task 3.
- [ ] **Step 2: Run them and watch them fail.**
- [ ] **Step 3: Implement** as the tests say; the whole card in `<app-card>`; legend and note `text-muted`.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: sharing card with the consent in a pearl box`

### Task 5: User administration

**Files:**
- Modify: `frontend/src/app/features/admin/admin-users.html`, `admin-users.ts`
- Test: `admin-users.spec.ts`, `frontend/src/app/features/shell/shell.spec.ts`

**Interfaces:**
- Consumes: `Card`, `button`, `chip`, `badge`, `ALERT`.
- Produces: in `AdminUsers`, `protected statusClasses(status: UserStatus): string`: active `bg-ok/10 text-ok`, pending `bg-coral text-navy`, disabled `bg-pearl text-navy` (each with the badge shape from `badge()`), and the admin badge `bg-navy text-white`.

- [ ] **Step 1: Write the failing tests**
  - "filters by status with chips": the filter links carry `chip(on)` classes: the current one `bg-navy text-white` and `aria-current="page"`, the others `border-line`.
  - "lists the users in one card": the list is inside `app-card`, rows divided by `divide-hairline`; the name `font-bold`; the email `wrap-anywhere`, no `truncate`.
  - "marks status and role with badges": active `text-ok`, pending `bg-coral text-navy`, disabled `bg-pearl`, admin `bg-navy text-white`.
  - "gives every action its role": "Approva"/"Riattiva" `bg-navy`; "Rendi amministratore"/"Togli amministratore" `border-line`; "Disattiva" `text-danger`.
  - error box `border-danger-line`; "keeps no old colours".
  - `shell.spec.ts` "keeps the pending badge coral with navy text": `[data-testid="pending-badge"]` has `bg-coral` and `text-navy`.
- [ ] **Step 2: Run them and watch them fail** (the shell test already passes: it pins today's colours).
- [ ] **Step 3: Implement** — `main` `mx-auto flex max-w-5xl flex-col gap-6 px-3.5 py-6 sm:px-6 md:px-10`; filter `nav` `flex flex-wrap gap-2` with chip links; list `<app-card>` around `ul class="divide-y divide-hairline"` (rows `py-4`, first and last without outer padding); meta line `text-xs text-muted`; loading and empty `text-muted`.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: user administration with chips, badges and buttons in their roles`

### Task 6: Whole check

- [ ] **Step 1: No stray colours anywhere in the app**
  Run: `cd frontend && grep -rnE "slate-|indigo-|gray-|(bg|text|border|ring)-(red|green|amber)-|font-display" src/app --include='*.html' --include='*.ts' | grep -v spec.ts`
  Expected: only `shared/page-header.ts` (`font-display` on the shared `h1`, decided earlier) — nothing else.
- [ ] **Step 2: Lint, format, tests, build** — each exit 0.
- [ ] **Step 3: Visual check** with the synthetic mock API (add the key, sharing and admin users routes if missing, synthetic data only): profile connected and not connected, sharing before and after consent, admin with the three statuses, at desktop and at 375 px. Expected: `scrollWidth === innerWidth` at 375 px; button rows wrap.
