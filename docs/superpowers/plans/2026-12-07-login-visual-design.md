# Login Page and Visual Identity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Zonedose its visual identity as Tailwind theme tokens and apply it to the login and the two account-status pages.

**Architecture:** Palette and fonts live once in `frontend/src/styles.css` (`@theme`). Three small shared pieces (logo, footer, exploded illustration) are standalone components; the login and account-status templates are rebuilt with them. Photos and fonts are served by the app itself, never by a third party.

**Tech Stack:** Angular 22 (standalone components, signals), Tailwind CSS 4 via `@tailwindcss/postcss`, Vitest through `ng test`, `@fontsource/sora`, `@fontsource/inter`.

**Spec:** `docs/superpowers/specs/2026-12-07-login-visual-design-design.md`. Visual reference (not committed): `/Users/paologiachino/Documents/zonedose/.superpowers/brainstorm/8018-1796645510/content/login-navy-v2.html`.

## Global Constraints

- Work in the worktree `/Users/paologiachino/Documents/zonedose-ui-login`, branch `feature/ui-login-design` (from `staging`). All commands below run in `frontend/`.
- Tokens: `pearl #F4F1EA` (60%, page background), `navy #141B2D` (30%), `coral #FF5A4E` (10%, primary action and small details only); one extra tint `pearl-deep #E9E4D8` for placeholders and borders.
- Text on coral is navy, never white. White text on navy at least 70% opacity.
- Fonts: Sora 300/400/600 as `--font-display`, Inter 400/500/600 as `--font-sans`, from `@fontsource`, only those weights.
- No request to any third-party host when a page loads (no Unsplash, Google Fonts or CDN URLs in the app).
- No invented numbers or claims; never a closed list of sports.
- UI copy in Italian, exactly as the spec gives it; code, comments, commits in English with `feat:`/`chore:`/`test:`/`docs:` prefixes.
- Sign-in stays a real page navigation to `/api/auth/google/login` (an `<a href>`, not a router link or API call). Error codes and messages in `login.ts` stay unchanged.
- New dependencies must be AGPL-compatible (OFL fonts are).
- Each commit passes `npm run lint`, `npm run format:check`, `npm test -- --watch=false`.

## Review Focus

1. **"Scopri le funzioni" with `<base href="/">`:** a plain `href="#features"` resolves to `/#features`, leaves `/login` and lands on a guarded route. It must scroll on the same page → Task 5 makes it a `<button>` calling `scrollIntoView` and tests it.
2. **Phones (360 px):** hero pills and the five sport tiles must wrap or scroll inside their row, never widen the page → Task 7 checks it in the browser at 360 px.
3. **Error alert on navy:** `?error=...` must stay `role="alert"`, readable on the hero → Task 5 keeps the existing error tests and adds a contrast-safe style.
4. **Footer year:** must be the current year, not a hard-coded 2026 → Task 3 tests it with a fake clock.
5. **Keyboard focus on the coral button over a photo:** a visible focus ring → Task 5 adds `focus-visible` styles to both buttons; Task 7 checks it by tabbing.

---

### Task 1: Theme tokens and self-hosted fonts

**Files:**
- Modify: `frontend/package.json` (via `npm install`), `frontend/package-lock.json`
- Modify: `frontend/src/styles.css`
- Modify: `frontend/src/index.html` (body classes)
- Modify: `.gitignore` (repo root): add `.superpowers/`

**Interfaces:**
- Produces: Tailwind classes `bg-pearl`, `bg-navy`, `bg-coral`, `bg-pearl-deep`, `text-*`/`border-*` equivalents, `font-display`, `font-sans` (default body font).

- [ ] **Step 1: Install the fonts**

Run: `npm install @fontsource/sora @fontsource/inter`
Expected: both appear under `dependencies` in `package.json`.

- [ ] **Step 2: Write the theme in `src/styles.css`**

Keep `@import 'tailwindcss';` first, then import only `@fontsource/sora/{300,400,600}.css` and `@fontsource/inter/{400,500,600}.css`, then an `@theme` block with `--color-pearl`, `--color-pearl-deep`, `--color-navy`, `--color-coral` (values from Global Constraints), `--font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;` and `--font-display: 'Sora', 'Inter', ui-sans-serif, sans-serif;`.

- [ ] **Step 3: Body classes in `index.html`**

Replace `bg-slate-50 text-slate-900` with `bg-pearl text-navy font-sans`.

- [ ] **Step 4: Verify the build and that fonts are bundled, not linked**

Run: `npm run build && grep -l "color-navy" dist/*/browser/*.css && ls dist/*/browser/media | grep -E "sora|inter" | head -3`
Expected: build succeeds, one CSS file matches, font files listed in `media/`.
Run: `grep -rE "fonts.googleapis|unsplash" dist/*/browser || echo clean`
Expected: `clean`.

- [ ] **Step 5: Lint, format, tests, commit**

Run: `npm run lint && npm run format:check && npm test -- --watch=false` → all pass (other pages now on pearl; nothing else changes).

```bash
git add .gitignore frontend/package.json frontend/package-lock.json frontend/src/styles.css frontend/src/index.html
git commit -m "feat: theme tokens and self-hosted fonts for the visual identity"
```

---

### Task 2: Logo component

**Files:**
- Create: `frontend/src/app/shared/logo.ts`
- Test: `frontend/src/app/shared/logo.spec.ts`

**Interfaces:**
- Produces: `Logo` component, selector `app-logo`, no inputs. Renders the mark SVG (`aria-hidden="true"`, class `text-coral`, path `M4 22 L12 10 L18 18 L22 12 L28 22`, stroke `currentColor`, width 3, round caps/joins) followed by `<span>Zonedose</span>` in `font-display font-semibold`. The wordmark inherits the parent's text colour.

- [ ] **Step 1: Write the failing test**

```ts
it('shows the coral mark and the wordmark', async () => {
  const el = await render(); // TestBed.createComponent(Logo), whenStable, nativeElement
  const svg = el.querySelector('svg');
  expect(svg?.getAttribute('aria-hidden')).toBe('true');
  expect(svg?.classList).toContain('text-coral');
  expect(el.textContent?.trim()).toBe('Zonedose');
});
```

- [ ] **Step 2: Run it, expect FAIL** (`npm test -- --watch=false`: cannot find `./logo`).
- [ ] **Step 3: Implement `Logo` in `shared/logo.ts`** (inline template, host class `inline-flex items-center gap-2`).
- [ ] **Step 4: Run tests, expect PASS.**
- [ ] **Step 5: Commit** — `git add frontend/src/app/shared/logo.ts frontend/src/app/shared/logo.spec.ts && git commit -m "feat: Zonedose logo component"`

---

### Task 3: Site footer

**Files:**
- Create: `frontend/src/app/shared/site-footer.ts`
- Test: `frontend/src/app/shared/site-footer.spec.ts`

**Interfaces:**
- Produces: `SiteFooter`, selector `app-site-footer`, no inputs; projects optional content (`<ng-content />`) as the note on the left. Right side: `Zonedose è un progetto <a>Adoon<span class="text-coral">Dev</span></a> · © {year}`, link `href="https://adoon.dev"`, `target="_blank"`, `rel="noopener"`. `year = new Date().getFullYear()`. Navy bar, `text-white/70`, wraps on narrow screens.

- [ ] **Step 1: Write the failing tests**

```ts
it('links AdoonDev in a new tab', async () => {
  const a = (await render()).querySelector('a');
  expect(a?.getAttribute('href')).toBe('https://adoon.dev');
  expect(a?.getAttribute('target')).toBe('_blank');
  expect(a?.getAttribute('rel')).toContain('noopener');
  expect(a?.textContent?.replace(/\s/g, '')).toBe('AdoonDev');
});

it('shows the current year', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2031-05-01'));
  expect((await render()).textContent).toContain('© 2031');
  vi.useRealTimers();
});

it('shows projected content as the note', async () => {
  // host test component: <app-site-footer><span class="note">Nota</span></app-site-footer>
  expect(hostEl.querySelector('app-site-footer .note')?.textContent).toBe('Nota');
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `SiteFooter`.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat: site footer with the AdoonDev link`

---

### Task 4: Photos and credits

**Files:**
- Create: `frontend/public/images/hero-hiking.webp` (1600 px wide), `frontend/public/images/sport-hiking.webp`, `sport-cycling.webp`, `sport-running.webp` (600 px wide)
- Create: `frontend/public/images/CREDITS.md`

**Interfaces:**
- Produces: URLs `/images/hero-hiking.webp`, `/images/sport-{hiking,cycling,running}.webp`. Later: `sport-xc-skiing.webp`, `sport-padel.webp` once Paolo picks them (see step 4).

- [ ] **Step 1: Download WebP directly from Unsplash's image CDN** (only at build time, here; the app never links it)

```bash
curl -fsSL -o public/images/hero-hiking.webp "https://images.unsplash.com/photo-1551632811-561732d1e306?w=1600&q=75&fm=webp"
```
Same with `w=600` for `sport-hiking` (same id), `sport-cycling` (`photo-1541625602330-2277a4c46182`), `sport-running` (`photo-1486218119243-13883505764c`).

- [ ] **Step 2: Verify** — Run: `file public/images/*.webp && du -h public/images/*.webp`. Expected: all `Web/P image`; hero under ~400 KB, tiles under ~120 KB (lower `q` if not).
- [ ] **Step 3: Write `CREDITS.md`**: one line per file — file name, photographer name and Unsplash photo page (open `https://unsplash.com/photos/<id>` to read the author), "Unsplash License".
- [ ] **Step 4: Propose cross-country skiing and padel candidates** — find 2–3 Unsplash candidates each (padel: a padel court with glass walls, not tennis or badminton), show them to Paolo, download the chosen ones as above and add credits. If not chosen yet, continue: Task 5 renders those two tiles as placeholders.
- [ ] **Step 5: Commit** — `chore: sport photos for the login, self-hosted, with credits`

---

### Task 5: Login page

**Files:**
- Create: `frontend/src/app/features/auth/activity-layers.ts` (exploded illustration)
- Modify: `frontend/src/app/features/auth/login.ts`, `login.html`
- Test: `frontend/src/app/features/auth/login.spec.ts`

**Interfaces:**
- Consumes: `Logo` (`app-logo`), `SiteFooter` (`app-site-footer`), image URLs from Task 4, theme classes from Task 1.
- Produces: `ActivityLayers`, selector `app-activity-layers`, host `aria-hidden="true"`, a static inline isometric SVG of four stacked layers labelled top to bottom "Training Effect", "Zone", "Potenza · cadenza", "Traccia GPS" (navy top layer with a coral line, as in the mockup). In `login.ts`: `protected readonly features: readonly { title: string; text: string }[]`, `protected readonly sports: readonly { name: string; image: string | null }[]`, `protected scrollToFeatures(): void`.

Copy (exact):
- Badge: `Sincronizzato con Garmin`. Headline: `Ogni uscita,` / `letta dentro.` (second line semibold). Paragraph: `Zonedose importa le tue attività e le scompone in zone, potenza e carico, per capire come ti alleni, non solo quanto.`
- Buttons: `Accedi con Google` (coral, navy text, Google mark), `Scopri le funzioni` (outline). Top bar pill: `Accedi`.
- Pills: `Multisport` / `ogni sport che registri`; `Zone FC e W` / `tempo in ogni zona`; `Sync auto` / `dal tuo Garmin`.
- Sports heading: `Qualunque sport pratichi`, aside `e tutti gli altri che registri`; tiles in order `Ciclismo`, `Corsa`, `Escursionismo`, `Sci di fondo`, `Padel` (placeholder text for `image: null`: name + `foto in arrivo`).
- Features eyebrow `Cosa fa Zonedose`, heading `Dentro ogni attività`; items: `Sincronizzazione Garmin` — `Le attività arrivano da sole, ogni giorno.`; `Zone cardio e di potenza` — `Quanto tempo passi in ogni zona, uscita per uscita.`; `Training Effect e carico` — `Effetto aerobico e anaerobico di ogni allenamento.`; `Traccia punto per punto` — `Distanza, velocità, potenza e cadenza lungo il percorso.`
- Footer note (projected): `Accesso su approvazione: dopo il primo login un amministratore abilita il tuo account.`

- [ ] **Step 1: Update the tests** (keep the existing error tests; the first `<a>` is no longer necessarily the Google one)

```ts
it('links every sign-in button to the backend as a real navigation', async () => {
  const links = [...(await render()).querySelectorAll('a')].filter((a) => a.textContent?.includes('Accedi'));
  expect(links.length).toBe(2);
  links.forEach((a) => expect(a.getAttribute('href')).toBe('/api/auth/google/login'));
  expect(links.some((a) => a.textContent?.includes('Accedi con Google'))).toBe(true);
});

it('lists the four features', async () => {
  const text = (await render()).querySelector('#features')?.textContent ?? '';
  for (const t of ['Sincronizzazione Garmin', 'Zone cardio e di potenza', 'Training Effect e carico', 'Traccia punto per punto'])
    expect(text).toContain(t);
});

it('scrolls to the features on the same page', async () => {
  const el = await render();
  const target = el.querySelector('#features') as HTMLElement;
  target.scrollIntoView = vi.fn();
  (el.querySelector('button') as HTMLButtonElement).click(); // "Scopri le funzioni"
  expect(target.scrollIntoView).toHaveBeenCalled();
});

it('serves every image from the app itself', async () => {
  for (const img of (await render()).querySelectorAll('img'))
    expect(img.getAttribute('src')).toMatch(/^\/images\//);
});

it('shows the footer with the approval note', async () => {
  expect((await render()).querySelector('app-site-footer')?.textContent).toContain('Accesso su approvazione');
});
```

- [ ] **Step 2: Run, expect the new tests to FAIL.**
- [ ] **Step 3: Implement `ActivityLayers`.** Draw the SVG by hand (isometric parallelograms, small vertical offsets, labels on the right); it must scale with its container (`viewBox`, `w-full`).
- [ ] **Step 4: Rebuild `login.html` / `login.ts`** following the spec's four sections and the mockup. Hero photo `alt=""` (decorative) with the navy gradient over it; tile photos `alt` = sport name, `loading="lazy"`. Error alert inside the hero above the buttons, `role="alert"`, e.g. `bg-white/95 text-navy` with a coral left border. Both buttons get `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`. `scrollToFeatures()` calls `scrollIntoView({ behavior: 'smooth' })` on `#features` (via `viewChild` or `document.getElementById`).
- [ ] **Step 5: Run tests, expect PASS; run lint and format.**
- [ ] **Step 6: Commit** — `feat: login page with the new visual identity`

---

### Task 6: Account-status pages

**Files:**
- Modify: `frontend/src/app/features/auth/account-status.ts`, `account-status.html`
- Test: create `frontend/src/app/features/auth/account-status.spec.ts`

**Interfaces:**
- Consumes: `Logo`, `SiteFooter` (no projected note), `LogoutButton`.

- [ ] **Step 1: Write the failing tests** (provide `ActivatedRoute` with `snapshot.data.status` and a stub `SessionService` whose `user()` returns `{ email: 'test@example.test' }`)

```ts
it.each([
  ['pending', 'Account in attesa di approvazione'],
  ['disabled', 'Account disattivato'],
])('shows the %s message with logo and footer, without the approval note', async (status, title) => {
  const el = await render(status);
  expect(el.querySelector('h1')?.textContent).toContain(title);
  expect(el.querySelector('app-logo')).not.toBeNull();
  expect(el.querySelector('app-site-footer')?.textContent).not.toContain('Accesso su approvazione');
  expect(el.querySelector('app-logout-button')).not.toBeNull();
});
```

- [ ] **Step 2: Run, expect FAIL** (no logo, no footer).
- [ ] **Step 3: Restyle**: full-height pearl page, logo on top (navy wordmark), centred white card with title (`font-display`), text, email line and logout button; `app-site-footer` at the bottom. Messages unchanged.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat: account-status pages in the new visual identity`

---

### Task 7: Visual check and final verification

**Files:** none unless issues are found (optional: `frontend/public/favicon.svg` from the logo mark plus `<link rel="icon" type="image/svg+xml">` in `index.html`, if time allows).

- [ ] **Step 1: Full checks** — Run: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`. Expected: all pass.
- [ ] **Step 2: Browser check** — with Orchard running (`docker compose up -d web` in the repo root) and `npm start`, open `http://localhost:4200/login` and `/login?error=failed`. At 1280 px and at 360 px: no horizontal scroll (`document.documentElement.scrollWidth <= innerWidth`), hero text readable on the photo, alert readable, "Scopri le funzioni" scrolls, Tab shows a visible focus ring on both hero buttons, Network tab shows no request to any host other than localhost.
- [ ] **Step 3: Screenshots for the PR** at both widths.
- [ ] **Step 4: Open the PR to `staging`** (English, what changes and how to test, one command per code block), after Paolo's go-ahead.
