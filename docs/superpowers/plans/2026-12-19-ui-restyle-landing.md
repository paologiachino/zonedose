# UI restyle, first pull request (tokens, fonts, landing 2C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the theme to the Corallo palette and Nunito, and rebuild the login/landing page as variant 2C: navy hero with a drawn track, the activity card explaining the four features, sports as photos with captions (trail running included).

**Architecture:** Colours and fonts live only in the `@theme` block of `frontend/src/styles.css`. The landing stays the `Login` component (`frontend/src/app/features/auth/`); two new presentational components join it: `LandingTrack` (decorative hero drawing) and `ActivityPreview` (the sample activity card, replacing `ActivityLayers`). No backend change, no routing change.

**Tech Stack:** Angular 22 (standalone components, signals), Tailwind CSS v4 (`@theme`), Vitest via `ng test`, `@fontsource/*`.

**Spec:** `docs/superpowers/specs/2026-12-19-ui-restyle-design.md` (mockups: canvas page "Palette e landing", artboard "Landing 2C", tweak `stileFoto` = B).

## Global Constraints

- Work on a branch from `staging` (`feature/ui-restyle-landing`); the pull request goes to `staging`.
- Copy in Italian, code, identifiers and comments in English; commit messages in English with a prefix (`feat:`, `chore:`, `test:`).
- No third-party requests at runtime: fonts self-hosted with `@fontsource/*`; images only from `/images/`.
- Token values (spec, "Palette"): `paper #FBFAF7`, `pearl #F4F1EA`, `pearl-deep #E9E4D8`, `line #E6E0D3`, `navy #141B2D`, `muted #6B6558`, `muted-on-navy #B3B8C6`, `coral #FF5A4E`, `coral-deep #B42E25`, `ok #146040`.
- Text on coral is navy, never white. Coral is for the main action and the logo mark; never in zone bars or legends.
- Zone colours come from `HR_ZONE_COLOURS` in `frontend/src/app/features/activities/format.ts`, unchanged.
- No invented numbers: the activity card says "dati di esempio".
- Sign-in stays Google only, every sign-in link is `href="/api/auth/google/login"` (a real navigation, not a router link).
- New dependencies AGPL-compatible: `@fontsource/nunito` (OFL).
- `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build` green in `frontend/`.

## Review Focus

- A sport without a photo (trail running today): the tile shows the "foto in arrivo" placeholder with its name and caption, never a broken `<img>`. Pinned in Task 4.
- An error from Google (`/login?error=…`) on a phone: the alert sits in the hero above the buttons, readable on navy, not hidden by the drawing. Pinned in Task 3 (alert inside the header, drawing `aria-hidden`).
- Screen readers: the hero drawing and the numbered badges are hidden; the card is announced as an example, not as the user's data. Pinned in Tasks 2 and 3.
- Zone colours drifting from the app's charts if someone edits one palette and not the other. Pinned in Task 2 (the card reads `HR_ZONE_COLOURS`, the test compares).
- Narrow screens (375 px): hero text, then buttons, then pills; features list above the card; sport tiles two per row. Checked by hand in Task 5 (no layout tests in jsdom).

---

### Task 1: Corallo tokens and Nunito

**Files:**
- Modify: `frontend/src/styles.css`
- Modify: `frontend/package.json`, `frontend/package-lock.json` (via npm)
- Modify: `frontend/src/app/shared/logo.ts`
- Test: `frontend/src/app/shared/logo.spec.ts`

**Interfaces:**
- Produces: Tailwind classes from the new tokens: `bg-paper`, `border-line`, `text-muted`, `text-muted-on-navy`, `text-coral-deep` (existing `pearl`, `pearl-deep`, `navy`, `coral`, `ok` unchanged); `font-sans` and `font-display` = Nunito; `font-logo` = Sora.

- [ ] **Step 1: Write the failing test** in `logo.spec.ts`

```ts
it('draws the wordmark in the logo font', async () => {
  const word = (await render()).querySelector('span');
  expect(word?.textContent).toBe('Zonedose');
  expect(word?.classList).toContain('font-logo');
});
```

- [ ] **Step 2: Run it and see it fail**

Run (in `frontend/`): `npm test -- --watch=false --include src/app/shared/logo.spec.ts`
Expected: FAIL, the class list has `font-display`, not `font-logo`.

- [ ] **Step 3: Fonts and tokens**

`npm install @fontsource/nunito` and `npm uninstall @fontsource/inter`.
In `styles.css`: import `@fontsource/nunito/500.css`, `600.css`, `700.css`, `800.css` and only `@fontsource/sora/600.css`; drop the Inter and the other Sora imports. In `@theme` add the five new colour tokens with the values above (lower-case hex, like the existing ones), set `--font-sans` and `--font-display` to `'Nunito', ui-sans-serif, system-ui, sans-serif` and add `--font-logo: 'Sora', ui-sans-serif, sans-serif`. Rewrite the palette comment: name the 60/30/10 roles (paper/pearl/line = 60, navy = 30, coral = 10), say text on coral is navy, links on light backgrounds use `coral-deep`, and coral stays out of zone charts.

- [ ] **Step 4: Logo wordmark** in `logo.ts`: the span's `font-display` becomes `font-logo`; update the doc comment (Sora is kept only for the wordmark).

- [ ] **Step 5: Run the tests and the build**

Run: `npm test -- --watch=false --include src/app/shared/logo.spec.ts` → PASS.
Run: `npm run build` → succeeds; `grep -ri inter dist/` finds no Inter font file.

- [ ] **Step 6: Commit**

```bash
git add src/styles.css package.json package-lock.json src/app/shared/logo.ts src/app/shared/logo.spec.ts
```

```bash
git commit -m "feat: Corallo palette tokens and Nunito, Sora kept for the logo"
```

---

### Task 2: Activity card (`ActivityPreview`) replacing `ActivityLayers`

**Files:**
- Create: `frontend/src/app/features/auth/activity-preview.ts`
- Create: `frontend/src/app/features/auth/activity-preview.spec.ts`
- Delete: `frontend/src/app/features/auth/activity-layers.ts` (in Task 4, when the login stops importing it)

**Interfaces:**
- Consumes: `HR_ZONE_COLOURS: readonly string[]` from `../activities/format`; tokens from Task 1.
- Produces: `@Component({ selector: 'app-activity-preview' }) export class ActivityPreview` with no inputs (static sample).

Content (spec, "Landing page", section 2), all copy verbatim:
- header: "Colle del Gran San Bernardo", "Sabato · Ciclismo · dati di esempio", badge 1 + "Sincronizzata da Garmin · 2 ore fa", badge 3 + coral chip "Training Effect 3,8" (navy text);
- badge 4 + "Traccia e profilo", then the profile SVG (`viewBox="0 0 480 130"`, `aria-hidden="true"`): fill path `M0 124 L0 104 C40 102 60 90 100 86 S160 60 200 56 260 34 300 24 360 16 380 28 420 52 440 78 480 94 L480 124 Z` in coral at 15% opacity, line path the same without the closing `L480 124 L0 124 Z` part (starts at `M0 104`) in coral, width 3, round caps, summit dot at (360, 16) in navy;
- three metrics on `bg-pearl`: "Distanza" "64 km", "Dislivello" "1.280 m", "Potenza media" "212 W";
- badge 2 + "Tempo nelle zone cardio": one bar of five segments, shares `[12, 38, 30, 15, 5]` for Z1…Z5, segment `i` coloured `HR_ZONE_COLOURS[i]`, width by `flex-grow`; below it "Z1 12%" … "Z5 5%" in `text-muted`.
- Badges: navy circles, white numbers, `aria-hidden="true"`, attribute `data-badge`. Card: `bg-paper`, `rounded-[28px]`, soft shadow, header separated by `border-line`. Root element `<article aria-label="Esempio di attività con dati di esempio">`.

- [ ] **Step 1: Write the failing tests** in `activity-preview.spec.ts`

```ts
const hexToRgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

it('says the activity is an example', async () => {
  const el = await render();
  expect(el.querySelector('article')?.getAttribute('aria-label')).toContain('dati di esempio');
  expect(el.textContent).toContain('dati di esempio');
});

it('colours the zones like the activity charts', async () => {
  const segments = [...(await render()).querySelectorAll<HTMLElement>('[data-zone]')];
  expect(segments.map((s) => s.style.backgroundColor)).toEqual(HR_ZONE_COLOURS.map(hexToRgb));
  expect(segments.map((s) => s.style.flexGrow)).toEqual(['12', '38', '30', '15', '5']);
});

it('numbers the four features and hides the numbers from screen readers', async () => {
  const badges = [...(await render()).querySelectorAll('[data-badge]')];
  expect(badges.map((b) => b.textContent?.trim()).sort()).toEqual(['1', '2', '3', '4']);
  badges.forEach((b) => expect(b.getAttribute('aria-hidden')).toBe('true'));
});

it('shows the sample metrics', async () => {
  const text = (await render()).textContent ?? '';
  for (const value of ['64 km', '1.280 m', '212 W', 'Training Effect 3,8']) {
    expect(text).toContain(value);
  }
});
```

(`render()` as in `logo.spec.ts`, with `ActivityPreview`.)

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --watch=false --include src/app/features/auth/activity-preview.spec.ts`
Expected: FAIL, cannot resolve `./activity-preview`.

- [ ] **Step 3: Implement `ActivityPreview`** in `activity-preview.ts`: inline template, a `protected readonly zones` array built from the shares and `HR_ZONE_COLOURS` (`{ name: 'Z1', share: 12, colour: … }`), segments bound with `[style.background-color]` and `[style.flex-grow]`.

- [ ] **Step 4: Run the tests**

Run: `npm test -- --watch=false --include src/app/features/auth/activity-preview.spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/app/features/auth/activity-preview.ts src/app/features/auth/activity-preview.spec.ts
```

```bash
git commit -m "feat: sample activity card for the landing page"
```

---

### Task 3: Hero with the drawn track

**Files:**
- Create: `frontend/src/app/features/auth/landing-track.ts`
- Modify: `frontend/src/app/features/auth/login.html` (the `<header>` only), `frontend/src/app/features/auth/login.ts` (imports)
- Delete: `frontend/public/images/hero-hiking.webp`; modify `frontend/public/images/CREDITS.md`
- Test: `frontend/src/app/features/auth/login.spec.ts`

**Interfaces:**
- Produces: `@Component({ selector: 'app-landing-track', host: { 'aria-hidden': 'true' } }) export class LandingTrack`, no inputs, an SVG that fills its positioned parent.

Drawing (spec, "Landing page", section 1): `viewBox="0 0 1440 760"`, `preserveAspectRatio="xMidYMid slice"`, absolutely positioned behind the header content (`-z-10`, `inset-0`). Seven white contour lines at 7% opacity, width 1.5: for `k` from -2 to 4, `M-20 {600-40k} C200 {560-40k} 320 {480-40k} 520 {470-40k} S860 {380-40k} 1000 {300-40k} 1300 {220-40k} 1460 {240-40k}`. Profile: fill `M-20 760 L-20 700 C120 690 200 660 300 650 S480 580 600 560 760 490 860 460 980 380 1060 360 1180 390 1260 420 1380 480 1460 500 L1460 760 Z` in coral at 10%; line from `M-20 700` along the same curve to `1460 500` in coral, width 4, round caps; summit marker at (1060, 360): coral dot r 8 and a coral ring r 18 at 40%.

Header changes: remove the photo `<img>` and the gradient `<div>`; keep `bg-navy text-white`, `app-logo`, the white "Accedi" pill, the "Sincronizzato con Garmin" pill, the error alert, both buttons and the three glass pills. Title in Nunito: first line `font-medium`, second line `font-extrabold`, size `text-4xl sm:text-6xl lg:text-7xl`, `tracking-tight`. Paragraph `text-muted-on-navy`. "Accedi con Google" button: `bg-coral text-navy font-extrabold`. Content in the left part only (`max-w-xl`), so the summit of the drawing stays visible on the right on desktop; bottom padding large (about `pb-40`) so the profile shows under the pills.

- [ ] **Step 1: Write the failing test** in `login.spec.ts`

```ts
it('draws the hero instead of showing a photo', async () => {
  const header = (await render()).querySelector('header');
  expect(header?.querySelector('img')).toBeNull();
  expect(header?.querySelector('app-landing-track')?.getAttribute('aria-hidden')).toBe('true');
});

it('shows a sign-in error inside the hero', async () => {
  expect((await render('failed')).querySelector('header [role=alert]')).not.toBeNull();
});
```

- [ ] **Step 2: Run and see the first fail**

Run: `npm test -- --watch=false --include src/app/features/auth/login.spec.ts`
Expected: FAIL in "draws the hero instead of showing a photo" (the header has the hiking photo).

- [ ] **Step 3: Implement `LandingTrack`** and the header changes above; add `LandingTrack` to `Login.imports`. Delete `hero-hiking.webp`. In `CREDITS.md` its row is shared with `sport-hiking.webp` (same source photo): remove only `hero-hiking.webp` from the first column and keep the row. `grep -r hero-hiking src public` must then find nothing.

- [ ] **Step 4: Run the tests**

Run: `npm test -- --watch=false --include src/app/features/auth/login.spec.ts`
Expected: PASS, including the existing sign-in link and error tests.

- [ ] **Step 5: Commit**

```bash
git add src/app/features/auth/landing-track.ts src/app/features/auth/login.html src/app/features/auth/login.ts src/app/features/auth/login.spec.ts public/images
```

```bash
git commit -m "feat: landing hero with a drawn track instead of a photo"
```

---

### Task 4: Features with the activity card, sports with captions

**Files:**
- Modify: `frontend/src/app/features/auth/login.html` (`<main>` and the root `<div>`), `frontend/src/app/features/auth/login.ts`
- Delete: `frontend/src/app/features/auth/activity-layers.ts`
- Test: `frontend/src/app/features/auth/login.spec.ts`

**Interfaces:**
- Consumes: `ActivityPreview` (Task 2), tokens (Task 1).
- Produces: `Login.sports: readonly { name: string; caption: string; image: string | null }[]`.

Order and copy (spec, "Landing page", sections 2 and 3):
- Root `<div>`: `bg-paper` instead of `bg-pearl`.
- Section 2 first (it keeps `#featuresSection`, `id="features"`, `scroll-mt-6`): kicker "Cosa fa Zonedose" in `text-coral-deep`, title "Dentro ogni attività", the four features as an `<ol>` with navy numbered circles 1–4 (number circle `aria-hidden`, feature title an `<h3>`, text `text-muted`), the `app-activity-preview` beside it (`lg:grid-cols-[1fr_1.2fr]`), stacked below on narrow screens. The feature icons are no longer shown; remove `icon` from `features`.
- Section 3 after it, in a full-width `bg-pearl` band: "Qualunque sport pratichi" and "e tutti gli altri che registri" (`text-muted`); six tiles, `grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`, each: photo `rounded-[22px]` about `h-52`, `object-cover`, no gradient, then the name (`font-extrabold`) and the caption (`text-sm text-muted`). Sports, in this order: Ciclismo "Strada, gravel e mountain bike" `/images/sport-cycling.webp`; Corsa "Strada e pista" `/images/sport-running.webp`; Trail running "Sentieri, salite e discese" `null`; Escursionismo "Montagna a piedi" `/images/sport-hiking.webp`; Sci di fondo "Classico e skating" `/images/sport-xc-skiing.webp`; Padel "Partite e allenamenti" `/images/sport-padel.webp`. A `null` image shows the existing placeholder ("foto in arrivo", dashed border, `bg-pearl-deep`) in the same rounded box, followed by name and caption like the others.
- `ActivityLayers` leaves `Login.imports`; delete `activity-layers.ts`.

- [ ] **Step 1: Replace the test "shows a photo for every example sport"** in `login.spec.ts` with:

```ts
const SPORTS = [
  ['Ciclismo', 'Strada, gravel e mountain bike'],
  ['Corsa', 'Strada e pista'],
  ['Trail running', 'Sentieri, salite e discese'],
  ['Escursionismo', 'Montagna a piedi'],
  ['Sci di fondo', 'Classico e skating'],
  ['Padel', 'Partite e allenamenti'],
];

function sportTiles(el: HTMLElement): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>('#sports li')];
}

it('shows the six example sports in order, each with its caption', async () => {
  const tiles = sportTiles(await render());
  expect(tiles.length).toBe(6);
  tiles.forEach((li, i) => {
    expect(li.textContent).toContain(SPORTS[i][0]);
    expect(li.textContent).toContain(SPORTS[i][1]);
  });
});

it('shows a photo for every sport that has one and a placeholder for trail running', async () => {
  const tiles = sportTiles(await render());
  tiles.forEach((li) => {
    const isTrail = li.textContent?.includes('Trail running');
    expect(li.querySelector('img') === null).toBe(!!isTrail);
  });
  expect(tiles[2].textContent).toContain('foto in arrivo');
});

it('explains the features next to the sample activity', async () => {
  expect((await render()).querySelector('#features app-activity-preview')).not.toBeNull();
});
```

The sports section gets `id="sports"`.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --watch=false --include src/app/features/auth/login.spec.ts`
Expected: FAIL on the three new tests (no `#sports`, five sports, no `app-activity-preview`).

- [ ] **Step 3: Implement** the data in `login.ts` and the template above; delete `activity-layers.ts`.

- [ ] **Step 4: Run the whole frontend suite**

Run: `npm test -- --watch=false`
Expected: PASS, including "lists the four features", "scrolls to the features on the same page" and "serves every image from the app itself".

- [ ] **Step 5: Commit**

```bash
git add src/app/features/auth
```

```bash
git commit -m "feat: landing features with the sample activity, sports with captions and trail running"
```

---

### Task 5: Checks and pull request

- [ ] **Step 1: Style and build** (in `frontend/`)

Run: `npm run lint && npm run format:check` → no errors.
Run: `npm test -- --watch=false` → all pass.
Run: `npm run build` → succeeds.

- [ ] **Step 2: Look at it** with Orchard running (`docker compose up -d --wait db` and `docker compose up -d web` at the repository root, then `npm start`): open `http://localhost:4200/login` at 1440 px and at 375 px, and `http://localhost:4200/login?error=failed`. Check against the Review Focus list: drawing behind the text, summit visible on desktop, alert readable, card below the features on the phone, trail running placeholder, sport tiles two per row on the phone. Compare with the canvas artboard "Landing 2C".

- [ ] **Step 3: Contrast spot check**: the coral button text (navy on coral 5.6:1), `text-muted-on-navy` paragraph, `text-coral-deep` kicker. Values are fixed by the spec; only check nothing ended up white on coral.

- [ ] **Step 4: Push and open the pull request to `staging`**, in English: what changes (tokens, Nunito, hero drawing, activity card, sports with captions, trail running placeholder, hiking photo removed), how to test (one command per code block), and the note that the internal pages still use the old Tailwind colours and come in later pull requests. Include the design document and this plan if the branch `chore/ui-restyle-design` is not merged yet (or rebase on it).
