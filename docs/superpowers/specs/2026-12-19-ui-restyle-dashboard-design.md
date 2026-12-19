# UI restyle: shell and dashboard ("Notte e corallo") — design

Date: 2026-12-19 · Status: approved by Paolo in conversation. It follows
`2026-12-19-ui-restyle-design.md` (palette and landing, shipped in PR #91) and
**supersedes three of its decisions**: the typography, the shape, and the rule that
coral never appears in charts. Everything else in that spec stands.

Mockups (Claude design canvas, private to Paolo):
https://claude.ai/artifact/ShwZdSo6E4wKquz9qAnVh3, page "Dashboard · nuove proposte".
The reference artboards are **"Proposta 1 · Notte e corallo"** (desktop) and
**"Proposta 1 · Notte e corallo, telefono"**. The dashed box at the top of the desktop
artboard is a note on the palette, not part of the page. Proposals 2 and 3 and the
page "Dashboard (Corallo)" are discarded alternatives, kept for comparison.

## Intent

The landing now has a look Paolo likes: a navy hero with a coral track. The signed-in
pages still use the old style (navy sidebar, white rounded cards, slate and indigo
classes) and the dashboard only covers recovery. Paolo wants a dashboard that reads
as the same product as the landing and is not "flat": the first Corallo drafts, all
paper and pearl with navy charts, were rejected for that.

## Goals

- The dashboard in two blocks:
  1. **Recupero**, inside a navy band that repeats the landing hero: greeting, period,
     the four recovery cards, the other values, the HRV and sleep charts, with the data
     drawn in coral.
  2. **Allenamento**, on paper: sport filter, period totals, distance per day, time per
     sport and the last activities with their sport.
- Depth: raised white cards, soft areas under the lines, today's bar highlighted.
- A light shell (pearl side menu) so the navy band is the one dark mass of the page.
- One type family and sharper corners across the app, landing included.
- Responsive down to 375 px, as the phone artboard shows.

## Non-goals

- Time in zones per period: it needs per-activity zone data in the list (backend
  change). Not in these pull requests.
- Comparison with the previous period (arrows, deltas on the totals).
- Weather.
- Restyling the other internal pages (activities, segments, profile, recovery pages,
  admin). They inherit the new font, radii and shell; their own restyle comes later.
- Dark mode.

## Anti-goals

- Coral in zone charts or zone legends: zones keep `HR_ZONE_COLOURS` and
  `POWER_ZONE_COLOURS`.
- A different colour per sport: sports are told apart by their label and badge, never
  by colour (Paolo rejected per-sport colours).
- White text on coral (3.1:1).
- Invented data: every number on the dashboard comes from the API; empty states stay.

## Approaches considered

Three directions, all with the same layout (canvas page "Dashboard · nuove proposte"):

1. **Notte e corallo**: the recovery block in a navy band like the landing hero, coral
   data on navy; training on paper with raised white cards. The landing is unchanged.
2. **Colori con significato**: navy side menu, one colour per recovery measure (teal,
   indigo, green, coral), training all coral, white cards on pearl.
3. **Sera**: the whole dashboard dark, continuing the hero; the landing sections would
   turn dark too.

**Picked: 1.** It reuses the landing's own image (coral track on navy), keeps one
accent colour, and needs no change to the landing beyond font and radii.

## Decisions

### Tokens

Changes to the `@theme` block in `frontend/src/styles.css` (names are the builder's
call; values are decided):

| Token | Value | Change | Use |
|---|---|---|---|
| `navy` | `#151b2c` | was `#141b2d` | text, band, active states; Paolo's chosen value |
| `navy-raised` | `#1f2840` | new | cards inside the navy band |
| `navy-panel` | `#1a2236` | new | chart panels and chips inside the band |
| `navy-line` | `#2c3550` | new | borders inside the band |
| `navy-track` | `#232c45` | new | the HRV normal-range band inside the band |
| `coral-soft` | `#ffa79f` | new | the second sleep stage on navy |

`palette.ts` (`NAVY`) follows the new navy, and so do the hard-coded `#141b2d` text
colours in `activities/format.ts` and their tests. Paper, pearl, line, muted,
muted-on-navy, coral, coral-deep and ok are unchanged.

Measured contrasts on the band: white on `navy-raised` 14.6:1, `muted-on-navy` on
`navy-raised` 7.4:1 and on `navy-panel` 8.0:1, coral line on `navy-raised` 4.8:1 and
on `navy-track` 4.5:1, navy on coral 5.6:1. All pass (text AA, graphics 3:1).

### Typography (supersedes "Nunito")

- **Inter** 400, 500, 600, 700, self-hosted with `@fontsource/inter` (OFL), as
  `--font-sans` and `--font-display`, across the app and the landing.
  `@fontsource/nunito` is removed.
- The logo keeps Sora 600.
- Weights move down one step where Nunito used 800: headings 700, labels 600.

### Shape (supersedes "Large soft radii")

Cards and panels 14 px, the navy band 22 px (20 px on phones), buttons, chips, period
and sport selectors and menu items 8 px, badges 6 px. Pills stay fully rounded only on
the landing (hero buttons and glass pills). Bars: `5px 5px 2px 2px`.
Raised cards: `0 1px 2px rgb(21 27 44 / 5%), 0 10px 28px -14px rgb(21 27 44 / 22%)`.

### Colour rule (supersedes "Coral inside data visualisations" as an anti-goal)

- Coral stays the action colour and the logo mark.
- **Coral is also the data colour of the recovery band**, and only there: sparklines,
  the HRV line and its area, the deepest sleep stage.
- In the training block data is navy; **today's bar is coral**, the only coral in that
  block besides links (`coral-deep`).
- Coral never appears in zone charts or legends (unchanged).

### Shell

- Desktop side menu on **pearl** with a `line` border; logo, group labels in `muted`,
  items in navy; the **active item navy with white text** (no coral dot).
- Garmin status box white on pearl, dot `ok`; the user row as today; "Esci" a white
  8 px button with a `line` border.
- Phone: a pearl top bar with the logo and a "Menu" button (8 px, white, `line`
  border, 44 px high); the drawer keeps today's behaviour (Escape, closes on
  navigation).
- The admin's pending badge stays coral with navy text.

### Dashboard

Desktop, top to bottom (see the artboard; copy as in today's `home.html` unless stated):

1. **Navy band** (`navy`, 22 px radius, shadow underneath), white text:
   - trail "Allenamento · Dashboard", the greeting, the subtitle in `muted-on-navy`;
   - the period selector 7/30/90 giorni on a white 8 % track: selected **coral with
     navy text**, the others white text;
   - "Recupero", four cards on `navy-raised`: badge on its own line above the label
     (badge 11 px; positive `rgb(74 222 128 / 16%)` with `#86efac` text, neutral
     white 10 % with white text), a coral dot and the label, the value, the detail line,
     the sparkline in coral with a coral area at 16 %;
   - the other values as chips on `navy-panel` with a `navy-line` border;
   - two panels on `navy-panel`: "HRV notturno" (coral line, dots and 14 % area, normal
     range band in `navy-track`, weekly average dashed in white at 50 %) and
     "Sonno per notte" (stages bottom-up: profondo coral, leggero `coral-soft`, REM
     `#7f8aa8`, sveglio `#e6e3dc`; legend above the chart). Axis labels and grid lines
     in `muted-on-navy` and white at low alpha.
2. **Allenamento** on paper, with a `line` divider:
   - heading and the **sport filter**: "Tutti gli sport" plus the user's sports
     (from `GET /api/garmin/sports`, labels from `SPORT_LABELS`); selected navy with
     white text, others white with a `line` border. On phones the chips scroll
     sideways.
   - **Totals** for the period and sport, four raised white cards: Distanza (and
     "in N uscite"), Dislivello, Tempo (sum of `duration_s`),
     Uscite ("in X giorni su Y").
   - **Distanza per giorno**: bars in navy, today in coral, value above each bar.
     For 30 and 90 days, one bar per week (Monday to Sunday), the current week in
     coral; the subtitle says so.
   - **Tempo per sport**: one horizontal bar per sport, navy on a pearl track, longest
     first.
   - **Ultime attività**: the five latest activities of the chosen sport. Each row: the
     name on the first line; the sport badge (pearl, navy text) and the date on the
     second; duration, distance, average HR and elevation in columns on desktop, on
     one wrapping line on phones. The whole row opens the activity. "Tutte le attività
     →" in `coral-deep`.
3. Empty and error states as today ("Collega Garmin", "Non riesco a leggere…",
   "Nessuna attività ancora"), restyled with the tokens.

The training block reads `GET /api/garmin/activities?from=&to=&sport=&limit=200` for
the period (it pages with `before` if 200 come back) and computes totals, days, weeks
and sports in the browser. No backend change.

### Phone

As the phone artboard: the band spans the width with 14 px margins; cards 2 × 2;
the period selector full width; totals 2 × 2; sport chips in one scrolling row;
activities stacked.

## Constraints

- Angular, Tailwind v4, ESLint, Prettier and Vitest stay green; tests never call the
  backend; ECharts stays for the HRV and sleep charts (its colours come from
  `palette.ts`, not Tailwind).
- Copy in Italian, code in English. AGPL-compatible dependencies (`@fontsource/inter`
  is OFL).
- Accessibility: AA contrast (measured above), real buttons with `aria-pressed` for
  the selectors, charts with an `aria-label` summary, the filter usable by keyboard.

## Left to the builder

- Whether the distance and time-per-sport charts use ECharts or plain HTML/SVG bars
  (the artboard uses plain bars).
- Component split (e.g. a `training-summary` pure function plus small components).
- The exact week labels at 30 and 90 days.

## Delivery

Four pull requests, in order, each to `staging`:

1. **Foundation**: tokens, Inter, radii; the landing adapted (font weights, radii of
   cards and tiles); `palette.ts` and `format.ts` navy.
2. **Shell**: the light side menu and phone top bar.
3. **Dashboard · recupero**: the navy band, cards, sparklines and the two charts.
4. **Dashboard · allenamento**: sport filter, totals, distance, time per sport, last
   activities.
