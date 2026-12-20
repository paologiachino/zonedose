# UI restyle: the internal pages ("Notte e corallo") — design

Date: 2026-12-20 · Status: approved by Paolo in conversation. It follows
`2026-12-19-ui-restyle-dashboard-design.md` (shell and dashboard, shipped in #93–#96 and
#99) and **supersedes one of its anti-goals**: zones now use navy shades, not
`HR_ZONE_COLOURS` and `POWER_ZONE_COLOURS`. Everything else in that spec stands: tokens,
Inter, radii, the shell, the colour rule, no per-sport colours, no white text on coral.

Mockups (Claude design canvas, private to Paolo):
https://claude.ai/artifact/ShwZdSo6E4wKquz9qAnVh3, page **"Pagine interne"**. Reference
artboards:

- "Dettaglio attività · A · fascia navy (consigliata)": **picked** by Paolo.
- "Attività · elenco", "Segmenti · elenco e mappa", "Recupero · pagina del sonno",
  "Profilo e Garmin".
- "Dettaglio attività · B · solo palette" is the discarded alternative, kept for
  comparison.

The dashed box at the top of each artboard is a note, not part of the page. Data in the
mockups is sample data; copy on the real pages stays as today unless stated.

## Intent

The dashboard now reads as the same product as the landing. The other signed-in pages
still use the old slate-and-indigo look, so moving from the dashboard to "Attività" feels
like another app. Paolo wants every internal page in the "Notte e corallo" style, so the
product reads as one thing.

## Goals

- Every internal page uses the new palette and the same small set of pieces: the navy
  band, raised white cards, chips, buttons in three roles, badges.
- The **activity detail** and the **recovery pages** open with a navy band, like the
  recovery block on the dashboard. Every other page stays on paper.
- Charts and maps drop indigo, orange and per-sport colours: data in navy, the chosen
  or highlighted thing in coral.
- Responsive down to 375 px.

## Non-goals

- New features, new data or backend changes. Every page shows what it shows today.
- Layout changes beyond what the artboards show (sections keep their order and content).
- The landing, the login, "pending" and "disabled" pages (restyled in #91–#93).
- Dark mode.

## Anti-goals

- A different colour per sport, anywhere (maps, legends, badges).
- White text on coral (3.1:1).
- Losing information: a colour removed must not be the only way something was told apart.
  Zones keep their number (Z1…), segments their sport badge, the training effect its label.
- Pages that look restyled but keep stray `slate-*` / `indigo-*` classes or old hex colours.

## Approaches considered

How to build it:

1. **Shared pieces first, then the pages.** One pull request adds the components and the
   colour constants every page will use; then one pull request per group of pages.
2. **Page by page** with hand-written Tailwind classes, as today: the same decisions
   (card, chip, button) repeated four times, drifting apart.
3. **Automatic swap** of `slate`/`indigo` classes for the new colours: fast, but colours
   only — no navy band, no single-colour maps; not the pages in the mockups.

**Picked: 1**, like the dashboard's "Foundation": pieces decided once stay the same
everywhere, and each page pull request only assembles them.

And for the activity detail, two looks: **A, a navy band at the top** (picked), or B,
the current layout on paper with the new palette.

## Decisions

### Shared pieces (first pull request)

Names and file split are the builder's call; the look is decided. Each piece lives in
`frontend/src/app/shared/` (or `shared/ui/`) with its own tests.

- **Page band**: navy, `radius-band` (22 px, 20 px on phones), `shadow-band`, white text,
  padding as the dashboard's band. Holds the trail (in `muted-on-navy`, the last item
  white), the `h1`, a subtitle line in `muted-on-navy`, optional actions on the right,
  and its content. The dashboard's band adopts it, so there is one.
- **Figure tile**: label, value with an optional unit. Two tones:
  - on navy: `navy-raised` background, label and unit in `muted-on-navy`, value white;
  - on paper: white, `shadow-raised`, label navy, unit `muted`.
- **Card**: white, 14 px radius, `shadow-raised`, a 1 px `#ece7dc` border (as the
  dashboard's training panels), an optional `h3` title.
- **Chip group**: real buttons with `aria-pressed`; selected navy with white text, others
  white with a `line` border; an optional count after the label (`muted-on-navy` on the
  selected chip, `muted` on the others); 8 px radius; wraps on desktop, scrolls sideways
  on phones (as the dashboard's sport filter, focus ring room included).
- **Segmented control on navy** (period, visibility, recovery measure): a white 8 % track;
  selected coral with navy text, others white text (as the dashboard's period selector).
- **Buttons**, three roles, 8 px radius, 600–700 weight:
  - primary: navy, white text;
  - secondary: white, `line` border, navy text;
  - destructive: white, red text `#b42318`, border `#f1c4bf`;
  - on navy: white 8 % background, white text, white 16 % border.
- **Badge**: 6 px radius, pearl with navy text on paper, white 10 % with white text on
  navy (as the dashboard's sport badge).
- **Links** in `coral-deep`; links that are an item's name (activity, segment) in navy,
  bold, no underline until hover.
- **Inputs** (search, select, date): `paper` background, `line` border, 8 px radius,
  label above in 13 px bold.
- **Colour constants** in `shared/charts/palette.ts`:
  - **Revised 2026-12-20 (Paolo, after PR 3)**: on the activity detail the heart rate and
    power zone bars and the best power by duration keep Garmin's colours
    (`HR_ZONE_COLOURS`, `POWER_ZONE_COLOURS`), because the hue itself tells the effort
    apart. The navy ramp below stays only on the landing's activity preview.
  - **Revised 2026-12-20 (Paolo)**: on the activity detail the elevation profile and the
    track charts (heart rate, speed, power, cadence) are coral, and the selected stretch is
    navy, as on the map. The compare page keeps the first activity navy and the second coral.
  - **zone ramp**: navy at rising opacity on white, Z1 lightest, last zone full navy —
    five steps for heart rate, seven for power — replacing `HR_ZONE_COLOURS` and
    `POWER_ZONE_COLOURS` everywhere (zone bars, power curve, the landing's activity
    preview). Each step meets 3:1 against its neighbour **or** carries its zone label
    on or next to it (the zone bars and legends already label every zone).
  - **two-series colours** for the compare page and stacked track charts: first navy,
    second coral (replacing indigo `#4f46e5` and orange `#f97316` in `line-chart.ts`).

### Colour rule for charts and maps (extends the dashboard's)

- Data is **navy** on paper: lines at about 1.8–2.2 px, areas navy at 8–10 %, grid lines
  `#ece7dc`, axis labels `muted`.
- **Coral marks the chosen or highlighted thing**: the selected stretch on the elevation
  profile (coral line, coral 10 % brush instead of orange), the chosen night on a
  recovery trend, the first place in a segment's times, the second activity in a
  comparison.
- **Maps**: every route and segment line coral, one colour for all sports; the selected
  stretch of a route navy on top of the coral; start marker white with a navy ring;
  clusters navy circles with white numbers. `SEGMENT_SPORT_COLORS` and the map legend by
  sport go; the sport stays in each segment's badge and popup.
- Recovery charts on the recovery pages keep the dashboard's sleep colours (profondo
  coral, leggero `coral-soft`, REM `sleep-rem`, sveglio `sleep-awake`) and draw other
  series in navy on paper. On white, `coral-soft` and `sleep-awake` are under 3:1, so the
  stages bar separates its segments with 2 px white gaps and every stage is named, with
  its time and share, in the list under the bar (the colour is never the only cue).

### Training effect

- On the activity detail the training effect moves into the navy band (artboard A): the
  label as a pill, **coral with navy text, for every label**, then aerobic, anaerobic
  (each with a thin coral bar on a white 12 % track) and load.
- **VO2 max**, shown today on the training effect card, stays in the same panel, next to
  the load.
- The panel is part of the band, so it is no longer a collapsible section and leaves the
  section menu.
- `EFFECT_COLOURS` (the per-label hues from Garmin) goes; the label text tells the kind of
  benefit. "Nessun beneficio" and unknown labels: the pill in white 10 % with white text.

### Pages

Copy as today unless stated. Breadcrumb trails as today.

1. **Attività (list)**:
   - header: trail, `h1`, "Collegamento Garmin →" on the right as a `coral-deep` link;
   - a card with the sport chips (with counts), the title search and the period select;
   - the list in one card, rows separated by `#ece7dc` lines: compare checkbox, name
     (navy bold link) with the private lock, sport badge and date line, then **the same
     figures each row shows today** (distance, duration, pace or average speed by sport,
     average HR), each with its own small label; the artboard's four figures are sample
     data. On phones the figures wrap under the name;
   - a row chosen for comparison has a very light coral background (`#fff6f5`);
   - the compare bar: navy, white text; buttons on navy, the confirming one ("Confronta")
     coral with navy text. **Both of today's modes keep their behaviour** and only change
     look: "confronta con X" (opened from the detail, with "Annulla", one row to tick) and
     "selezione di due" (each choice removable with its ×, "Confronta" once two are
     chosen). No new "Annulla" in the second mode.
2. **Attività (detail)**, artboard A:
   - **navy band**: trail, name as `h1`, sport badge and date line, the visibility
     segmented control and "Confronta con…" (on-navy button) on the right; four figure
     tiles on navy: Distanza, Durata, FC media, Dislivello when the activity has them,
     otherwise the first four figures the page shows today; the training effect panel; the elevation line
     in coral at 35 % running across the bottom of the band, decorative (`aria-hidden`);
   - under the band, on paper: the section menu as white pills; "Altri dati" as one card
     of label–value rows in two columns (all the figures not in the band); then the
     existing sections in their order (Cadenza e tecnica, Percorso with map and elevation
     profile and track charts, Segmenti, Tempo nelle zone, Potenza), each a card or a
     group of cards, restyled with the rules above.
3. **Confronto** (`/activities/compare`): no artboard and no navy band; it stays on
   paper with cards. The first activity is navy and the second coral, in every chart and
   in the colour marker next to each activity's name.
4. **Segmenti (list)**: header with the subtitle; a card with search, sport chips,
   terrain chips, the sort chips and "Proposte N →"; the map card (coral lines, navy
   clusters, no sport legend); the list in one card, each row: name link, sport and
   terrain badges, distance–grade–gain, passes, best, last.
5. **Segmento (detail)**: no artboard; on paper with the same pieces: map card, a figures
   card, the times as a card with rows, first place medal coral with navy text, the rest
   pearl; "Miglior tempo" in `ok`.
6. **Recupero** (`/recovery/:metric/:date`), artboard "Recupero · pagina del sonno":
   - "← Dashboard" link above;
   - **navy band**: trail, `h1` (the measure), the night or day line, the date stepper
     (on-navy buttons) on the right; the measure switch (HRV, Sonno, Body Battery,
     FC a riposo) with the look of the segmented control on navy (it stays a set of
     links); then the measure's values from `metrics.ts`, in their order: **the first four
     numeric values as figure tiles, the rest as small chips** in `navy-raised`
     (label `muted-on-navy`, value white). A value that is a word, not a number (HRV
     "Stato"), is a badge on navy above the tiles, as on the dashboard's cards. Optional
     values that are missing are left out, so the tiles move up;
   - under it, on paper: the measure's cards (for sleep: stages bar and list, what makes
     up the score with "Ottimo" in `ok`, the rest navy) and the 30-day trend in navy with
     the chosen day as a coral dot.
   - The other three measures follow the same split: band with the headline figures, the
     detail and trend on paper.
7. **Profilo**: cards up to about 760 px wide; photo card (avatar with a pearl ring, the
   three photo buttons: secondary, secondary, destructive "Rimuovi"); "Garmin" `h2`;
   the Garmin card (status dot and word in `ok` when connected, the three buttons:
   primary "Sincronizza ora", secondary "Sostituisci chiave", destructive "Scollega");
   the sharing card (consent in a pearl box, radio buttons with navy accent).
8. **Garmin key** (connect form) and **sharing**: the same card, input and button pieces.
9. **Amministrazione utenti**: the same pieces: a card with the pending users, rows with
   name and actions (approve primary, reject destructive); the admin's pending badge in
   the menu stays coral with navy text.

Empty, loading and error states keep their copy and take the new pieces (errors: the
existing red box, restyled: white card, red text `#b42318`, border `#f1c4bf`).

### Phone

No phone artboards; the dashboard's phone rules apply:

- the navy band spans the width with 14 px margins and a 20 px radius; its figure tiles
  2 × 2; its right-hand actions move under the title and wrap;
- chip groups scroll sideways; cards stack; list rows put their figures on one wrapping
  line under the name;
- no page scrolls sideways at 375 px.

## Constraints

- Angular, Tailwind v4, ESLint, Prettier and Vitest stay green; tests never call the
  backend; ECharts and MapLibre stay; their colours come from `palette.ts`.
- When a page is done, its templates and components hold no `slate-*`, `indigo-*`,
  `gray-*` classes and no old hex colours (`#4f46e5`, `#f97316`, `#475569`, the zone
  and effect hues). A test or lint check per page is the builder's call.
- Copy in Italian, code in English. No new dependencies.
- Accessibility: AA contrast; chips and segmented controls are buttons with
  `aria-pressed`; charts keep their `aria-label` summaries; the decorative line in the
  band is `aria-hidden`; focus rings visible on paper (navy) and on navy (white).

## Left to the builder

- Component names, file split, and whether pieces are components or shared classes.
- Exact zone-ramp opacities (within the 3:1-or-labelled rule).
- How "Altri dati" lays out each sport's figures (two columns on desktop, one on phones).
- Whether the dashboard adopts the shared band and figure tile in the first pull request
  or in a follow-up.

## Delivery

Five pull requests, in order, each to `main` (Paolo's choice, as for #93–#99), then a
`main` → `staging` pull request to keep staging in line:

1. **Pezzi comuni**: band, figure tile, card, chip group, segmented control, buttons,
   badge, inputs, the zone ramp and two-series colours in `palette.ts`.
2. **Attività**: list, detail (navy band, training effect, maps and charts) and compare.
3. **Segmenti**: list, detail, maps without per-sport colours.
4. **Recupero**: the four measure pages with the navy band.
5. **Profilo, Garmin e amministrazione**.
