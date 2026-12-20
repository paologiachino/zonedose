# UI restyle: shared pieces for the internal pages — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the pieces every internal page will be rebuilt from (navy page band, figure tile, card, chip group, segmented control, class helpers for buttons, badges, inputs, links and alerts, the zone ramp and two-series colours). The dashboard adopts them, so there is only one of each.

**Architecture:** Small standalone Angular components in `frontend/src/app/shared/ui/`. They are used for blocks with structure: band, tile, card, chip group, segmented control. Pieces that sit on elements of their own (`<button>`, `<a>`, `<input>`, badges) are class-string helpers in `shared/ui/ui-classes.ts`, because one style must work on a button and on a link. Chart and map colours go in `shared/charts/palette.ts`; `format.ts` keeps its constant names, so every zone user follows. The dashboard swaps its hand-written markup for the components, and its existing tests prove nothing moved.

**Tech Stack:** Angular 22 (standalone components, signals, `model()`), Tailwind v4 `@theme` tokens, Vitest, ESLint and Prettier.

**Spec:** `docs/superpowers/specs/2026-12-20-ui-restyle-pages-design.md` ("Shared pieces", "Colour rule for charts and maps", "Constraints"). The tokens, radii and dashboard look come from `docs/superpowers/specs/2026-12-19-ui-restyle-dashboard-design.md`.

## Global Constraints

- Navy is exactly `#151b2c`; coral `#ff5a4e`; links `coral-deep` (`#b42e25`).
- No white text on coral. A coral background always takes navy text.
- No colour per sport, anywhere.
- No `slate-*`, `indigo-*` or `gray-*` classes and no old hex colours (`#4f46e5`, `#f97316`, `#475569`) in the new pieces.
- Radii: cards and panels 14 px (`rounded-2xl`), the band 22 px on desktop and 20 px on phones (`rounded-band`, `rounded-band-sm`), buttons, chips and segmented controls 8 px (`rounded-lg`), badges 6 px (`rounded-md`).
- Accessibility:
  - chips and segmented options are `<button type="button">` with `aria-pressed`;
  - the focus ring is navy on paper and white on navy (`focus-visible:outline-2 focus-visible:outline-offset-2`);
  - AA contrast.
- Text is never cut short with an ellipsis (no `truncate`): long text wraps.
- Copy is in Italian; code, comments and commits are in English, with the prefixes `feat:`, `fix:`, `test:`, `docs:` and `chore:`.
- Tests are Vitest and never call the backend; lint and format must stay green. No new dependencies.

## Review Focus

1. **"Tutti" as a `null` value.** A chip group whose first option has the value `null` must mark it pressed when `selected` is `null`, and clicking it must emit `null`, not `undefined` or `"null"`.
2. **Long or many chips at 375 px.** The group scrolls sideways inside its row, the page itself never scrolls sideways, and the focus ring is not clipped.
3. **A figure tile with no unit, or the value `—`.** There must be no stray space and no empty unit `<span>`.
4. **Zone colours for every zone.**
   - Five heart rate colours and seven power colours, Z1 the lightest and the last zone full navy.
   - The landing's activity preview and the zone bars follow without code changes of their own.
5. **The dashboard does not move.**
   - The band keeps `data-testid="recovery-band"`.
   - The period and sport buttons keep their text and `aria-pressed`, and are still usable by keyboard.
   - The totals keep their label, value and detail.

---

## File Structure

- Modify `frontend/src/styles.css`: four tokens.
- Modify `frontend/src/app/shared/charts/palette.ts` and `palette.spec.ts`: the zone ramps, the two-series colours, the grid and muted chart colours.
- Modify `frontend/src/app/features/activities/format.ts` and `format.spec.ts`: the zone constants point at the ramps.
- Modify `frontend/src/app/features/activities/line-chart.ts` and `line-chart.spec.ts`: the series colours.
- Create `frontend/src/app/shared/ui/ui-classes.ts` and `ui-classes.spec.ts`.
- Create `frontend/src/app/shared/ui/page-band.ts`, `figure-tile.ts`, `card.ts`, `chip-group.ts` and `segmented-control.ts`, each with its `.spec.ts`.
- Modify `frontend/src/app/features/home/home.html`, `home.ts` and `home.spec.ts`: adopt the pieces.

---

### Task 1: Tokens and chart colours

**Files:**
- Modify: `frontend/src/styles.css` (the `@theme` block, next to the other colours)
- Modify: `frontend/src/app/shared/charts/palette.ts`, `palette.spec.ts`
- Modify: `frontend/src/app/features/activities/format.ts`, `format.spec.ts`
- Modify: `frontend/src/app/features/activities/line-chart.ts`, `line-chart.spec.ts`

**Interfaces:**
- Produces:
  - **Tailwind colours:**
    - `danger` `#b42318`
    - `danger-line` `#f1c4bf`
    - `hairline` `#ece7dc`
    - `chosen` `#fff6f5`
  - **From `palette.ts`:**
    - `zoneRamp(alphas: readonly number[]): string[]`
    - `HR_ZONE_RAMP: readonly string[]`
    - `POWER_ZONE_RAMP: readonly string[]`
    - `SERIES: { readonly first: string; readonly second: string }`
    - `GRID = '#ece7dc'`
    - `MUTED = '#6b6558'`
  - **From `format.ts`:** `HR_ZONE_COLOURS` and `POWER_ZONE_COLOURS` keep their names and now equal the ramps.

- [ ] **Step 1: Write the failing tests**

In `palette.spec.ts`:

```ts
it('mixes navy over white for the zones, Z1 lightest and the last zone full navy', () => {
  expect(zoneRamp([0, 0.5, 1])).toEqual(['#ffffff', '#8a8d96', '#151b2c']);
  expect(HR_ZONE_RAMP).toEqual(['#c5c6ca', '#9d9fa6', '#737680', '#444956', '#151b2c']);
  expect(POWER_ZONE_RAMP).toEqual([
    '#d0d1d5', '#b4b6bb', '#9698a0', '#777b85', '#575b67', '#363b4a', '#151b2c',
  ]);
});

it('draws a first series in navy and a second in coral, on light grid lines', () => {
  expect(SERIES).toEqual({ first: '#151b2c', second: '#ff5a4e' });
  expect([GRID, MUTED]).toEqual(['#ece7dc', '#6b6558']);
});
```

In `format.spec.ts`, replace the test that pins the Garmin hues with this one:

```ts
expect(HR_ZONE_COLOURS).toEqual(HR_ZONE_RAMP);
expect(POWER_ZONE_COLOURS).toEqual(POWER_ZONE_RAMP);
```

In `line-chart.spec.ts`, add a test with two series:
- the first series' line colour is `SERIES.first`;
- the second series' line colour is `SERIES.second`.

Read the colours from the option the `FakeChartRenderer` received, the same way the file's other tests read the option.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd frontend && npm test -- --watch=false --include src/app/shared/charts/palette.spec.ts --include src/app/features/activities/format.spec.ts --include src/app/features/activities/line-chart.spec.ts`

Expected: the palette tests fail because `zoneRamp` and `SERIES` are not exported, the format test fails with the old Garmin hues, and the line-chart test fails with `#4f46e5`.

- [ ] **Step 3: Implement**

- **`zoneRamp`:** each channel is `round(255 − (255 − navy) × alpha)`, written as lower-case `#rrggbb`.
- **The ramps:**
  - `HR_ZONE_RAMP = zoneRamp([0.25, 0.42, 0.6, 0.8, 1])`
  - `POWER_ZONE_RAMP = zoneRamp([0.2, 0.32, 0.45, 0.58, 0.72, 0.86, 1])`
- **`format.ts`:**
  - `HR_ZONE_COLOURS = HR_ZONE_RAMP` and `POWER_ZONE_COLOURS = POWER_ZONE_RAMP`;
  - the doc comments say: navy shades, Z1 lightest, every zone labelled where it is drawn.
- **`line-chart.ts`:** `FIRST_COLOUR` and `SECOND_COLOUR` become `SERIES.first` and `SERIES.second`.
- **`styles.css`:** the four tokens, each with a one-line comment on its use.

Tests that pinned `HR_ZONE_COLOURS` values elsewhere, such as `activity-preview.spec.ts`, already read the constant and must pass unchanged. If one hard-codes a Garmin hue, point it at the constant.

- [ ] **Step 4: Run them and watch them pass**

Run: the same command as in Step 2, then `npm test -- --watch=false --include src/app/features/auth --include src/app/features/activities`

Expected: everything passes.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/styles.css frontend/src/app/shared/charts frontend/src/app/features/activities
git commit -m "feat: navy zone shades, navy and coral series and tokens for the internal pages"
```

---

### Task 2: Class helpers for buttons, badges, chips, inputs, links and alerts

**Files:**
- Create: `frontend/src/app/shared/ui/ui-classes.ts`, `ui-classes.spec.ts`

**Interfaces:**
- Consumes: the Task 1 tokens `danger`, `danger-line` and `chosen`.
- Produces:
  - `type ButtonRole = 'primary' | 'secondary' | 'danger' | 'on-navy'`
  - `button(role: ButtonRole): string`
  - `badge(tone?: 'light' | 'dark'): string`, with `'light'` as the default
  - `chip(on: boolean): string`
  - `segment(on: boolean): string`
  - the constants `INPUT`, `FIELD_LABEL`, `LINK`, `NAME_LINK` and `ALERT`, all `string`

- [ ] **Step 1: Write the failing tests**

```ts
const has = (classes: string, ...want: string[]) =>
  want.forEach((c) => expect(classes.split(/\s+/)).toContain(c));

it('gives buttons three roles on paper and one on navy, all 8 px', () => {
  has(button('primary'), 'rounded-lg', 'bg-navy', 'text-white', 'focus-visible:outline-navy');
  has(button('secondary'), 'rounded-lg', 'border', 'border-line', 'bg-white', 'text-navy');
  has(button('danger'), 'rounded-lg', 'border', 'border-danger-line', 'bg-white', 'text-danger');
  has(button('on-navy'), 'rounded-lg', 'border', 'border-white/16', 'bg-white/8', 'text-white', 'focus-visible:outline-white');
});

it('draws badges pearl on paper and white 10 % on navy, 6 px', () => {
  has(badge(), 'rounded-md', 'bg-pearl', 'text-navy');
  has(badge('dark'), 'rounded-md', 'bg-white/10', 'text-white');
});

it('fills a chosen chip navy and a chosen segment coral with navy text', () => {
  has(chip(true), 'border-navy', 'bg-navy', 'text-white');
  has(chip(false), 'border-line', 'bg-white', 'text-navy');
  has(segment(true), 'bg-coral', 'text-navy');
  has(segment(false), 'text-white');
  expect(segment(true)).not.toMatch(/text-white/);
});

it('styles inputs, links and alerts with the theme', () => {
  has(INPUT, 'rounded-lg', 'border', 'border-line', 'bg-paper');
  has(LINK, 'text-coral-deep');
  has(NAME_LINK, 'font-bold', 'text-navy');
  has(ALERT, 'border-danger-line', 'bg-white', 'text-danger');
  for (const c of [button('primary'), chip(true), INPUT, LINK, ALERT]) {
    expect(c).not.toMatch(/slate-|indigo-|gray-|truncate/);
  }
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd frontend && npm test -- --watch=false --include src/app/shared/ui/ui-classes.spec.ts`

Expected: they fail because the module is missing.

- [ ] **Step 3: Implement `ui-classes.ts`**

- Every helper returns one class string, with Tailwind class names written in full so Tailwind finds them. Never build a class name from pieces.
- **Buttons:** `inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-bold whitespace-nowrap`, plus the role's colours and its hover:
  - primary: `hover:bg-navy/90`;
  - secondary and danger: `hover:bg-pearl`;
  - on navy: `hover:bg-white/14`.
- **Chips:** copy the dashboard sport filter's classes (`home.html`), without the scroll wrapper.
- **Segments:** copy the dashboard period buttons' classes.
- **`FIELD_LABEL`:** `flex flex-col gap-1.5 text-[13px] font-bold`.
- **`NAME_LINK`:** `font-bold text-navy hover:underline wrap-break-word`.
- **`ALERT`:** a bordered white box, `rounded-2xl` with padding.

- [ ] **Step 4: Run them and watch them pass**

Run: the same command as in Step 2.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/shared/ui
git commit -m "feat: shared classes for buttons, badges, chips, inputs, links and alerts"
```

---

### Task 3: Page band, figure tile and card

**Files:**
- Create: `frontend/src/app/shared/ui/page-band.ts`, `figure-tile.ts`, `card.ts`, and a `.spec.ts` for each

**Interfaces:**
- Consumes: `PageHeader` (`shared/page-header.ts`, with inputs `trail`, `heading`, `subtitle` and `tone`). Its projected content sits on the right.
- Produces:
  - **`PageBand`**, selector `app-page-band`:
    - inputs `trail: readonly string[]` (required), `heading: string` (required) and `subtitle?: string`;
    - content marked `bandActions` goes into the header's right side, all other content below it.
  - **`FigureTile`**, selector `app-figure-tile`:
    - inputs `label: string` (required), `value: string` (required), `unit?: string`, `detail?: string` and `tone: 'light' | 'dark'` (default `'light'`).
  - **`Card`**, selector `app-card`:
    - input `heading?: string`, shown as an `h3`;
    - its content goes under the heading.

- [ ] **Step 1: Write the failing tests**

Render each component with the `TestBed` pattern of the existing shared specs, such as `page-header.spec.ts`.

PageBand:
- host classes include `bg-navy`, `text-white`, `rounded-band-sm`, `md:rounded-band` and `shadow-band`;
- the `h1` shows the heading in `text-white`;
- the last trail item has `aria-current="page"`;
- a `<button bandActions>` lands inside the header row, and a `<p>` without the attribute lands after the header.

FigureTile:
- light tone:
  - `{label:'Distanza', value:'50', unit:'km', detail:'in 5 uscite'}` renders `Distanza`, `50 km` and `in 5 uscite`;
  - host classes include `bg-white` and `shadow-raised`.
- dark tone: host classes include `bg-navy-raised`, and the label has `text-muted-on-navy`.
- Review Focus 3: `{label:'Durata', value:'—'}` renders the value text exactly `—`, with no unit `<span>` and no trailing space.

Card:
- host classes include `rounded-2xl`, `bg-white`, `shadow-raised` and `border-hairline`;
- with `heading:'Altri dati'` there is an `h3` with that text;
- without a heading there is no `h3`.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd frontend && npm test -- --watch=false --include src/app/shared/ui`

Expected: they fail because the modules are missing.

- [ ] **Step 3: Implement**

- **PageBand:**
  - host classes: `flex flex-col gap-7 rounded-band-sm bg-navy px-5 py-7 text-white shadow-band md:rounded-band md:px-9 md:pt-8 md:pb-9`, the same as the dashboard band today;
  - template: `<app-page-header tone="dark" …><ng-content select="[bandActions]" /></app-page-header><ng-content />`.
- **FigureTile:**
  - styles as the dashboard totals today (`home.html`, `training-totals`);
  - dark tone: `bg-navy-raised`, label and unit in `muted-on-navy`, value white;
  - the unit is a separate `<span>`, rendered only when given.
- **Card:**
  - host classes: `block rounded-2xl border border-hairline bg-white p-5 shadow-raised sm:p-6`;
  - the `h3` is `text-lg font-bold`.

- [ ] **Step 4: Run them and watch them pass**

Run: the same command as in Step 2.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/shared/ui
git commit -m "feat: shared navy page band, figure tile and card"
```

---

### Task 4: Chip group and segmented control

**Files:**
- Create: `frontend/src/app/shared/ui/chip-group.ts`, `segmented-control.ts`, and a `.spec.ts` for each

**Interfaces:**
- Consumes: `chip(on)` and `segment(on)` from Task 2.
- Produces:
  - `type OptionValue = string | number | null`, exported from `chip-group.ts`;
  - `interface ChipOption { value: OptionValue; label: string; count?: number }`;
  - **`ChipGroup`**, selector `app-chip-group`:
    - inputs `label: string` (required; becomes the group's `aria-label`) and `options: readonly ChipOption[]` (required);
    - `selected = model<OptionValue>(null)`.
  - **`SegmentedControl`**, selector `app-segmented`:
    - inputs `label: string` (required) and `options: readonly { value: OptionValue; label: string }[]` (required);
    - `selected = model<OptionValue>(null)`;
    - it is drawn for navy backgrounds.

- [ ] **Step 1: Write the failing tests**

ChipGroup:
- the host holds a `role="group"` element whose `aria-label` is the `label` input;
- each option is a `button[type=button]`, and exactly the selected one has `aria-pressed="true"`.
- Review Focus 1:
  - with options `[{value:null,label:'Tutti'},{value:'cycling',label:'Ciclismo'}]` and `selected` `null`, "Tutti" is pressed;
  - clicking "Ciclismo" sets `selected()` to `'cycling'`;
  - clicking "Tutti" again sets it to `null`, checked with `toBeNull()`.
- `count: 156` renders after the label, in its own `<span>`.
- Review Focus 2: the group's classes include `overflow-x-auto`, `max-sm:pt-1` (room for the focus ring) and `sm:flex-wrap`, and no option has `truncate`.

SegmentedControl:
- `role="group"` with the label;
- the selected option has `aria-pressed="true"` and the classes `bg-coral` and `text-navy`;
- clicking another option changes `selected()`;
- numeric values work: options `7`, `30` and `90`, with `selected` `7`, then a click on "30 giorni" gives `30`.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd frontend && npm test -- --watch=false --include src/app/shared/ui`

Expected: the new specs fail because the modules are missing.

- [ ] **Step 3: Implement**

- **ChipGroup wrapper:** move the dashboard sport filter's wrapper classes here, the ones that let the row scroll sideways on phones.
- **SegmentedControl track:** `flex gap-1 rounded-lg bg-white/8 p-1`.
- Each button uses `chip()` or `segment()`; the count span is `font-semibold` and muted (`text-muted-on-navy` on a chosen chip, `text-muted` otherwise).
- Track each `@for` by value.

- [ ] **Step 4: Run them and watch them pass**

Run: the same command as in Step 2.

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/shared/ui
git commit -m "feat: shared chip group and segmented control"
```

---

### Task 5: The dashboard adopts the pieces

**Files:**
- Modify: `frontend/src/app/features/home/home.html`, `home.ts`, `home.spec.ts`

**Interfaces:**
- Consumes:
  - `PageBand`, `FigureTile`, `ChipGroup`, `SegmentedControl` and `OptionValue` from Tasks 3–4;
  - `Sport` from the Garmin service.
- Produces: no new public API.

- [ ] **Step 1: Write the failing test**

In `home.spec.ts`, cover Review Focus 5:

```ts
it('draws its recovery band, period, sport filter and totals with the shared pieces', async () => {
  const page = await render();
  expect(page.querySelector('[data-testid=recovery-band]')?.tagName).toBe('APP-PAGE-BAND');
  expect(page.querySelector('app-segmented [role=group]')?.getAttribute('aria-label')).toBe('Periodo');
  expect(page.querySelector('app-chip-group [role=group]')?.getAttribute('aria-label')).toBe('Sport');
  expect(page.querySelectorAll('[data-testid=training-totals] app-figure-tile')).toHaveLength(4);
});
```

Use the file's own `render()` and `settle()` helpers, and the fixtures that make the training block show totals.

- [ ] **Step 2: Run it and watch it fail**

Run: `cd frontend && npm test -- --watch=false --include src/app/features/home/home.spec.ts`

Expected: the new test fails, because the band is a `DIV`. The others pass.

- [ ] **Step 3: Implement**

- **Band:** replace the band `<div>` and its `<app-page-header>` with `<app-page-band data-testid="recovery-band" [trail] [heading] [subtitle]>`. The period selector goes in as `<app-segmented bandActions label="Periodo" …>`, with `selected` set to `period()` and `selectedChange` calling `choose`.
- **Sport filter:** replace it with `<app-chip-group label="Sport" [options]="sportOptions()" [selected]="sport()" (selectedChange)="chooseSport($any($event))" />`.
  - `sportOptions = computed(() => [{ value: null, label: 'Tutti gli sport' }, ...sports().map(s => ({ value: s.sport, label: sportLabels[s.sport] }))])`: the same labels the template uses today (`SPORT_LABELS`).
  - If `$any` is refused by the lint rules, add a small typed handler that narrows `OptionValue` to `Sport | null` instead.
- **Totals:** each becomes an `<app-figure-tile [label] [value] [detail] />`.
- Remove the imports and helpers this leaves unused.

- [ ] **Step 4: Run it and watch it pass, with every old dashboard test**

Run: `cd frontend && npm test -- --watch=false --include src/app/features/home`

Expected: everything passes, the earlier tests unchanged:
- period and sport clicks found by button text;
- `aria-pressed`;
- totals text such as `'50 km'` and `'in 5 uscite'`.

A test that fails because it looked up a class or a `div` that has moved is updated to look up the same thing through the shared piece. Ledger each such change as a ruling.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/features/home
git commit -m "feat: the dashboard uses the shared band, period, sport filter and figure tiles"
```

---

### Task 6: Whole-app check

- [ ] **Step 1: Run every check**

Run: `cd frontend && npm run lint && npm run format:check && npm test -- --watch=false && npm run build`

Expected: exit 0.

- [ ] **Step 2: Look at it**

Look at the dashboard with the dev server and the synthetic mock API at 1440 px and at 375 px. It must look as it does on `main`:
- the band, the period selector and the sport chips, which scroll sideways on phones with an unclipped focus ring;
- the totals 2 × 2 on phones;
- no sideways page scroll (`document.documentElement.scrollWidth === 375`).

Then open an activity with heart rate zones and the landing's activity preview: the zone bars are navy shades, Z1 lightest, each labelled.

Expected: the dashboard looks as it does on `main`, and zones are navy shades.
