# UI restyle: palette and landing page — design

Date: 2026-12-19 · Status: approved by Paolo in conversation; supersedes the first
draft of the same day (mockups with the rotated photo mosaic).

> **Partly superseded** by `2026-12-19-ui-restyle-dashboard-design.md`: its
> Typography (Inter replaces Nunito), Shape (sharper radii) and colour rule (coral as
> the data colour inside the dashboard's navy band) replace the ones below, and the
> navy token becomes `#151b2c`.

Mockups (Claude design canvas, private to Paolo):
https://claude.ai/artifact/ShwZdSo6E4wKquz9qAnVh3, page "Palette e landing".
The reference artboards are **"Palette 60·30·10 · tre proposte"** (column *Corallo*),
**"Landing 2C · Attività che spiega le funzioni (Corallo)"** (tweak `stileFoto` on
*B · Foto con didascalia*) and **"Sport · immagine esplosa o foto"** (row B).
Everything else on that page is a discarded alternative, kept for comparison. The page
"Mockup (dicembre)" holds the earlier drafts for the internal pages; they still use the
blue palette and are only a reference for layout.

## Intent

Make Zonedose more attractive and consistent, starting from the page every visitor
sees. Two problems drive it:

1. The colour rule exists only on paper. `frontend/src/styles.css` declares a 60-30-10
   palette (pearl, navy, coral), but the pages mostly use ad hoc Tailwind colours:
   at the time of writing about 44 `bg-slate-*`, 21 `bg-indigo-*` and a dozen
   red, amber, emerald and lime classes, against 9 `bg-pearl` and 16 `bg-coral`.
2. Paolo is not convinced by a photo as the landing background (neither the current
   hiking photo nor the rotated mosaic of the first draft). The landing should show
   what Zonedose does, not a stock outdoor mood.

## Goals

- One palette, used by role, with the 60-30-10 split written down and enforced
  through `@theme` tokens.
- A new landing page (variant 2C): dark hero with a drawn track, the real activity card
  explaining the features, sports in photos with captions.
- Keep what already works: the logo, the landing copy, the Google-only sign-in, the
  heart rate zone colours.
- Desktop first, responsive down to phones.

## Non-goals

- The shell (side menu, top bar) and the internal pages (dashboard, activities,
  segments, personal area). They follow in later pull requests with the same tokens;
  their mockups will be redrawn in the Corallo palette first.
- Dark mode.
- Changing sign-in: Google only, `/api/auth/google/login`, approval by the
  administrator.
- The weather section: it stays off the landing until the meteo service runs.

## Anti-goals

- Third-party requests at runtime. Fonts are self-hosted with `@fontsource/*`; the
  canvas loads Google Fonts only because it has to.
- Invented numbers or claims. The activity card shows sample data and says so
  ("dati di esempio"); the pills state facts only.
- A closed list of sports: the six tiles are examples, the copy says "e tutti gli altri
  che registri".
- Coral inside data visualisations: coral is the action colour. It must never be
  mistaken for a zone.
- Text on coral in white (3.1:1, below WCAG AA).

## Approaches considered

**Palette.** Three 60-30-10 palettes, each with its own zone scale:
*Ghiacciaio* (white, ink `#0F1B2D`, blue `#0066CC`, the first draft's look),
*Corallo* (the current pearl/navy/coral, refined) and *Alpino* (fog `#F4F6F3`,
forest `#16302B`, trail-marker orange `#FF7A1A`). **Picked: Corallo.** It keeps the
identity Zonedose already has and answers open decision 1 of the first draft: keep navy
and coral, change fonts, radii and spacing.

**Landing.** Three directions without a background photo: (1) the product as the image,
light hero with an activity card; (2) a dark hero with a drawn track and contour lines;
(3) a photo inside a rounded frame. Paolo liked (2) for background and palette, and the
activity card of (1). Three merges were drawn: 2A card in the hero, 2B centred hero with
a wide card straddling the dark and light parts, 2C card in the features section.
**Picked: 2C.** The hero stays as clean as (2), and the card replaces the isometric
illustration as the explanation of the features.

**Sport images.** A: name over the photo on a dark gradient (today); B: clean photo,
name and one line below; C: monochrome photos with a navy tint; D: an "exploded"
three-layer illustration per sport instead of a photo. D was evaluated (consistent with
the message, no photo credits, but repetitive and colder). **Picked: B.**

**Zones.** The palettes came with their own zone scales; **picked: keep the current
`HR_ZONE_COLOURS`** (grey, light blue, green, orange, red), which Garmin users
recognise.

## Decisions

### Palette (Corallo, 60-30-10)

| Role | Share | Token | Value | Use |
|---|---|---|---|---|
| Page | 60 | `paper` (new) | `#FBFAF7` | page background |
| Surface | 60 | `pearl` | `#F4F1EA` | cards on paper, alternating sections, side menu |
| Surface, deep | 60 | `pearl-deep` | `#E9E4D8` | placeholders, pressed states |
| Line | 60 | `line` (new) | `#E6E0D3` | thin borders, dividers |
| Structure | 30 | `navy` | `#141B2D` | text, hero, footer, active menu item, numbered badges |
| Secondary text | — | `muted` (new) | `#6B6558` | dates, labels, descriptions |
| Secondary text on navy | — | `muted-on-navy` (new) | `#B3B8C6` | paragraphs and notes on navy |
| Accent | 10 | `coral` | `#FF5A4E` | the main button, the logo mark, one detail per screen |
| Accent text | 10 | `coral-deep` (new) | `#B42E25` | links and accent text on light backgrounds |
| Positive | — | `ok` | `#146040` | unchanged |

Token names are the builder's call as long as they say the role; the values are
decided. Measured contrasts (WCAG): navy on coral 5.6:1, `coral-deep` on pearl 5.5:1
and on paper 6.0:1, `muted` on pearl 5.1:1, `muted-on-navy` on navy 8.7:1, navy on
pearl 15.2:1. All AA for body text.

Rules:
- Coral is for the one main action per screen (on the landing: "Accedi con Google")
  and the logo mark. Not for charts, not for decoration in bulk.
- Text on coral is navy.
- New code uses the tokens; raw Tailwind palette colours (`slate`, `indigo`, ...) are
  replaced page by page as each page is restyled, not all at once.

### Typography

- Nunito (weights 500, 600, 700, 800) for all text, self-hosted with
  `@fontsource/nunito`. It replaces Inter and Sora as `--font-sans` and
  `--font-display`.
- The logo keeps its wordmark in Sora 600, so only `@fontsource/sora/600.css` stays.
- Hero title: weight 500 for the first line, 800 for the second ("Ogni uscita," /
  "letta dentro."), size about `clamp(40px, 5.4vw, 70px)`, tight tracking.

### Shape

Large soft radii (cards 22–28 px, tiles 22 px, pills fully rounded), pill buttons,
thin borders in `line`, soft shadows only on elements that float (the activity card).

### Landing page (variant 2C)

Top to bottom, copy unchanged from today's `login.html` unless stated:

1. **Hero (navy).** Behind it, an inline SVG drawn once: faint white contour lines
   (about 7% opacity) and an elevation profile in coral with a 10% coral fill, ending
   at a marked summit. No photo. Content on the left:
   - nav: `app-logo` (unchanged) and the white "Accedi" pill;
   - pill "Sincronizzato con Garmin" with a coral dot;
   - title, paragraph (in `muted-on-navy`), the error message when present
     (unchanged behaviour);
   - buttons: "Accedi con Google" (coral, navy text, Google mark) and
     "Scopri le funzioni" (outline, scrolls to the features as today);
   - the three glass pills: Multisport, Zone FC e W, Sync auto.
   On narrow screens the drawing stays behind the text; nothing else is hidden.
2. **"Cosa fa Zonedose · Dentro ogni attività" (paper).** Two columns: on the left the
   four features as a numbered list (1 Sincronizzazione Garmin, 2 Zone cardio e di
   potenza, 3 Training Effect e carico, 4 Traccia punto per punto, texts from
   `login.ts`); on the right the **activity card**, which replaces
   `activity-layers.ts`:
   - header: "Colle del Gran San Bernardo", "Sabato · Ciclismo · dati di esempio",
     badge 1 + "Sincronizzata da Garmin · 2 ore fa", badge 3 + coral chip
     "Training Effect 3,8";
   - badge 4 + "Traccia e profilo": elevation profile (coral line, light coral fill);
   - three metrics on pearl: Distanza 64 km, Dislivello 1.280 m, Potenza media 212 W;
   - badge 2 + "Tempo nelle zone cardio": a stacked bar in `HR_ZONE_COLOURS` with
     "Z1 12% … Z5 5%" below.
   The badges are navy circles with white numbers, matching the list. The card is
   static markup, not wired to real data; its numbers are illustrative.
   The coral chip is the card's one accent; the zone bar keeps the zone colours.
3. **"Qualunque sport pratichi" (pearl band).** Six tiles, style B: rounded photo
   (radius 22, about 210 px high on desktop), then the name in bold and one line in
   `muted`. Order and lines: Ciclismo "Strada, gravel e mountain bike"; Corsa "Strada
   e pista"; Trail running "Sentieri, salite e discese"; Escursionismo "Montagna a
   piedi"; Sci di fondo "Classico e skating"; Padel "Partite e allenamenti". No
   gradient over the photos.
4. **Footer** (`app-site-footer`, navy, unchanged): the approval note on the left,
   "Zonedose è un progetto AdoonDev · © year" on the right.

### Zones

Keep `HR_ZONE_COLOURS` and `POWER_ZONE_COLOURS` in
`frontend/src/app/features/activities/format.ts` as they are. Orange and red zones are
close to coral, so coral stays out of zone charts and zone legends.

## Constraints

- Angular, Tailwind v4 (`@theme` in `frontend/src/styles.css`), ESLint, Prettier and
  Vitest stay green; tests never call the backend.
- Copy in Italian, code and comments in English.
- New dependencies must be AGPL-compatible (`@fontsource/nunito`, a new dependency, is OFL).
- Photo credits stay in `frontend/public/images/CREDITS.md`.
- Accessibility: real links and buttons, AA contrast, the hero drawing is decorative
  (`aria-hidden`), the activity card is described for screen readers as sample data.

## Left to the builder

- Exact token names (see the table), spacing scale and breakpoints.
- How the activity card is split into components; it may become reusable for the
  dashboard later, but that is not required now.
- **Trail running photo.** There is none in `frontend/public/images/` yet. Until Paolo
  provides one, the tile uses the existing "foto in arrivo" placeholder
  (`image: null` in `login.ts`). The test "shows a photo for every example sport" in
  `login.spec.ts` must then allow the placeholder (or the photo is added first).
- Removing `activity-layers.ts` and its use, and any test that depends on it.
- Whether `pearl-deep` keeps its current role or only serves placeholders.

## Delivery

1. Tokens and fonts in `styles.css` (Corallo values, Nunito, Sora 600 for the logo).
2. Landing page 2C, one pull request with step 1 if small enough, otherwise right after.
3. Later, one pull request each: the shell, then the internal pages, redrawn in this
   palette on the canvas first.
