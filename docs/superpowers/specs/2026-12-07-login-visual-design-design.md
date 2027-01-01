# Login page and visual identity — design

Date: 2026-12-07 · Status: approved

## Intent

Zonedose has no visual identity yet: plain Tailwind, no theme, a login that is a
title and a button. The login is the first page anyone sees, and it should also
win over new visitors who do not know Zonedose: it explains what the platform
does, shows sport, and leads to "Sign in with Google".

This work sets the visual identity (palette, fonts, logo) as reusable Tailwind
tokens and applies it to the login and the two account-status pages. The rest of
the app adopts the tokens later, page by page.

The approved mockup is
`.superpowers/brainstorm/8018-1796645510/content/login-navy-v2.html` in the main
checkout (not committed; a reference only, its markup is a starting point, not
code to copy as is).

## Goals

- Theme tokens in `frontend/src/styles.css` (`@theme`), used by every new class.
- A login page that works as a small landing page: hero, sports, features, footer.
- The account-status pages (`/pending`, `/disabled`) in the same visual family.
- A reusable logo component.

## Non-goals

- Restyling the shell, home, activities, Garmin or admin pages (later, one PR each).
- Dark mode.
- Changing sign-in behaviour: the button still navigates to
  `/api/auth/google/login`; error codes and messages stay as they are.
- The AdoonDev website itself.

## Anti-goals (a failure even if it works)

- Any request to a third party when the page loads (Unsplash, Google Fonts, CDNs):
  the site is on a private network and visitors' privacy matters. Everything is served
  from the app.
- Invented numbers or claims ("340+ users", "4.9 rating"): only true facts.
- Naming a closed list of sports: Zonedose is multisport; photos are examples.
- Accent colour with white text below WCAG AA contrast.

## Constraints

- Angular 22, Tailwind CSS 4 (`@tailwindcss/postcss`), standalone components,
  Vitest unit tests that never call the backend; ESLint and Prettier must pass.
- AGPL-3.0: fonts and images must have compatible licences.
- UI copy is Italian (as today); code, comments and docs in English.

## Approaches considered

- **A. Theme tokens first, then the login (chosen).** Palette and fonts defined
  once with `@theme`; pages use classes like `bg-navy`, `text-coral`. One place
  to change a colour; other pages can adopt it easily.
- B. Login only, hard-coded colours (`bg-[#141B2D]`). Faster, but colours repeat
  everywhere and the next page would redo the work.
- C. A component library (Angular Material, Spartan). Too heavy for one page and
  fights a custom look.

Paolo chose A.

## Decisions

### Palette (60-30-10)

| Token | Hex | Role |
|---|---|---|
| `pearl` | `#F4F1EA` | 60%: page background |
| `navy` | `#141B2D` | 30%: hero, footer, feature icons, body text |
| `coral` | `#FF5A4E` | 10%: primary action and small details only |

Tints may be added as needed (for example a `pearl` darker shade like `#E9E4D8`
for placeholders and borders); keep the set small.

Contrast rule: text on `coral` is `navy` (about 5.6:1), never white (about 3.1:1).
Coral as text on navy is fine (about 5.6:1). White text on navy uses at least 70%
opacity.

### Typography

Display: **Sora** (300, 400, 600). Body: **Inter** (400, 500, 600). Both OFL
(AGPL-compatible), self-hosted through `@fontsource/sora` and `@fontsource/inter`,
added to `frontend/package.json` in this work (they are not there yet), importing
only the weights listed, from `styles.css`. Exposed as `--font-display` and
`--font-sans`.

### Logo

The mark is a coral polyline (a rising-and-falling line, like a profile) next to
"Zonedose" in Sora semibold. Paolo approved it as in the mockup:

```svg
<svg viewBox="0 0 32 32"><path d="M4 22 L12 10 L18 18 L22 12 L28 22" fill="none"
  stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
```

It becomes a standalone component in `frontend/src/app/shared/` with the mark
always coral and the wordmark colour set by the parent (white on navy, navy on
pearl). Replacing `favicon.ico` with this mark is left to the builder (nice to
have).

### Login page structure (top to bottom)

1. **Hero** (navy background, full width): a hiking photo covering the hero,
   faded into navy from the left so the text reads. Top bar with the logo and an
   "Accedi" pill button (white). Then a small glass badge "Sincronizzato con
   Garmin", the headline "Ogni uscita, / **letta dentro.**" (Sora, light + semibold),
   one paragraph ("Zonedose importa le tue attività e le scompone in zone, potenza
   e carico, per capire come ti alleni, non solo quanto."), the coral button
   "Accedi con Google" (navy text, Google mark) and an outline button "Scopri le
   funzioni" that scrolls to the features. Below, three glass pills:
   "Multisport · ogni sport che registri", "Zone FC e W · tempo in ogni zona",
   "Sync auto · dal tuo Garmin". The current error alert (`?error=...`) appears
   in the hero, above the buttons, readable on navy.
2. **Sports strip** (pearl): heading "Qualunque sport pratichi" with "e tutti gli
   altri che registri"; five photo tiles with captions: cycling, running, hiking,
   cross-country skiing, padel.
3. **Features** ("Cosa fa Zonedose" / "Dentro ogni attività"): four items with a
   navy icon tile each — Sincronizzazione Garmin; Zone cardio e di potenza;
   Training Effect e carico; Traccia punto per punto (texts as in the mockup).
   Beside them (below on narrow screens) the **exploded illustration**.
4. **Footer** (navy): "Accesso su approvazione: dopo il primo login un
   amministratore abilita il tuo account." and "Zonedose è un progetto
   AdoonDev · © {current year}", where "AdoonDev" links to `https://adoon.dev`
   (new tab, `rel="noopener"`), "Dev" in coral. The site does not exist yet; the
   domain is registered, so the link stays.

Both "Accedi" buttons are real page navigations to `/api/auth/google/login`, as
today (not router links, not API calls).

### Exploded illustration ("what's inside")

One activity split into stacked layers, labelled: Traccia GPS, Potenza · cadenza,
Zone, Training Effect. Drawn as a **static inline SVG** (isometric layers), not
CSS 3D transforms: the CSS version glitched at some widths. Decorative:
`aria-hidden`, with the meaning already given by the feature list.

### Photos

Self-hosted in `frontend/public/images/`, WebP, sized for their slot (hero about
1600 px wide, tiles about 600 px), with a `CREDITS.md` there naming each photo,
author and Unsplash link (Unsplash licence). Already chosen (Unsplash ids):

- hiking, hero and tile: `photo-1551632811-561732d1e306`
- cycling: `photo-1541625602330-2277a4c46182`
- running: `photo-1486218119243-13883505764c`

Still to find: **cross-country skiing** and **padel** (the candidate tried for padel
was badminton). The builder proposes candidates and Paolo picks before the PR is
merged. Until then the two tiles may show the placeholder style from the mockup.

### Account-status pages

`/pending` and `/disabled` keep their content and logout button, restyled: pearl
background, logo on top, a centred card, the same navy footer bar with the
AdoonDev and © line. No photo. The approval sentence appears only on the login
(on these pages the user has already signed in, and on `/disabled` it would
mislead); so the footer is a `shared/` component that takes that sentence as
optional projected content. *(Builder's call, confirmed in review.)*

## Left to the builder

- Exact token names beyond the three above, spacing, radii, shadows.
- Responsive details: how the hero and the five tiles reflow on phones (the page
  must work from 360 px wide with no horizontal scroll).
- How "Scopri le funzioni" scrolls (keep it working with the router's base href).
- Icon glyphs for the four features (inline SVG; no icon font from a CDN).
- Unit tests: at least the Google sign-in links, the error message, the four
  features and the AdoonDev link; existing `login.spec.ts` behaviour stays covered.
- Whether `index.html`'s `bg-slate-50 text-slate-900` moves to the tokens now
  (allowed, as long as the other pages still look right).
- Adding `.superpowers/` to `.gitignore`.
