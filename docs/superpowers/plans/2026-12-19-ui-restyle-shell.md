# UI restyle shell (light side menu) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull request 2 of the dashboard restyle: the signed-in frame becomes light (pearl side menu, pearl phone top bar), so the dashboard's navy band can be the page's one dark mass.

**Architecture:** Only the shell and the two small components it hosts change: `features/shell/shell.html` and `shell.ts` (menu classes), `features/shell/garmin-status-box.ts`, `shared/logout-button.ts`. The content column gets the paper background; the body stays pearl for the pages without the shell.

**Tech Stack:** Angular 22, Tailwind CSS v4 tokens from PR 1, Vitest via `ng test`.

**Spec:** `docs/superpowers/specs/2026-12-19-ui-restyle-dashboard-design.md`, section "Shell" and Delivery step 2. Mockups: canvas page "Dashboard · nuove proposte", artboards "Proposta 1 · Notte e corallo" (desktop side menu) and "… telefono" (top bar).

## Global Constraints

- Branch `feature/ui-restyle-shell` from `main` (PR 1 is merged there); pull request in English.
- Side menu and phone top bar on `pearl` with a `line` border; text `navy`; group labels `muted`.
- Active menu item `bg-navy text-white`, no coral dot; idle items `text-navy hover:bg-pearl-deep`.
- Garmin box `bg-white` on pearl, dot `ok`; "Esci" a white 8 px (`rounded-lg`) button with a `line` border; the phone "Menu" button the same, at least 44 px high.
- Focus rings on light surfaces are `outline-navy` (coral on pearl is under 3:1).
- The admin's pending badge stays `bg-coral text-navy`.
- Behaviour unchanged: drawer, Escape, close on navigation, links, the Garmin box states.
- `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build` green.

## Review Focus

- Text left white on the new pearl background (invisible): Task 1's test pins the idle items to `text-navy`; Task 2's tests pin the box and the button; a grep for `text-white` in `features/shell` closes it.
- A focus ring that disappears on pearl: every `focus-visible:outline-coral` in the shell files becomes `outline-navy` — grep in Task 3.
- The account-status page also uses `app-logout-button`: removing the `dark` tone must leave it readable — Task 2's test covers the one remaining style.
- The Garmin box error state keeps a coral dot on white (3.1:1, fine for a dot) and its link stays a link.
- The phone drawer shows the same menu as the desktop: it shares `sidebarBody`, so its colours change with Task 1.

---

### Task 1: Light desktop side menu, paper content

**Files:**
- Modify: `frontend/src/app/features/shell/shell.html`, `frontend/src/app/features/shell/shell.ts`, `frontend/src/app/features/shell/shell.spec.ts`

**Interfaces:**
- Produces: `activeClasses = 'bg-navy text-white'`, `idleClasses = 'text-navy hover:bg-pearl-deep'` in `Shell`.

- [ ] **Step 1: Write the failing tests**

Change the existing `'marks only the current entry active at %s'` expectations to:

```ts
expect(on.classList).toContain('bg-navy');
expect(on.classList).toContain('text-white');
expect(on.classList).not.toContain('hover:bg-pearl-deep');
const off = link(idle);
expect(off.classList).not.toContain('bg-navy');
expect(off.classList).toContain('text-navy');
```

Add:

```ts
it('draws the side menu on pearl, without the coral dot, next to paper content', () => {
  const { el } = setup(USERS.active);
  const aside = el.querySelector('aside') as HTMLElement;
  expect(aside.classList).toContain('bg-pearl');
  expect(aside.classList).not.toContain('bg-navy');
  expect(aside.querySelectorAll('nav .bg-coral').length).toBe(0);
  expect(el.querySelector('aside + div')?.classList).toContain('bg-paper');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- --watch=false --include src/app/features/shell/shell.spec.ts`
Expected: FAIL on `bg-navy` (active item) and `bg-pearl` (aside).

- [ ] **Step 3: Implement**

- `shell.ts`: the two class strings above; update the comment.
- `shell.html` desktop `aside`: `bg-pearl text-navy border-r border-line` instead of `bg-navy text-white`; the logo link `text-navy`; group labels `text-muted`; remove the dot `<span>` before each label; the bottom block `border-t border-line`; the user link `hover:bg-pearl-deep`, name `text-navy`.
- The content column (`div.min-w-0.flex-1`) gets `bg-paper`.

- [ ] **Step 4: Run the tests**

Run: `npm test -- --watch=false --include src/app/features/shell/shell.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit** — `feat: light side menu with the active item in navy`

### Task 2: Garmin box and "Esci" for light surfaces

**Files:**
- Modify: `frontend/src/app/features/shell/garmin-status-box.ts`, `frontend/src/app/shared/logout-button.ts`, `frontend/src/app/shared/logout-button.spec.ts`, `frontend/src/app/features/shell/shell.html`, `frontend/src/app/features/shell/shell.spec.ts`

**Interfaces:**
- Changes: `LogoutButton` loses its `tone` input (only the shell used `dark`).

- [ ] **Step 1: Write the failing tests**

`logout-button.spec.ts`:

```ts
it('is a white 8 px button with a thin border, readable on light surfaces', async () => {
  // same TestBed setup as 'signs out when pressed'
  const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
  for (const c of ['rounded-lg', 'border-line', 'bg-white', 'text-navy']) {
    expect(button.classList).toContain(c);
  }
});
```

`shell.spec.ts`, inside the `'shows the Garmin box when %s'` case, after the text checks:

```ts
const card = box.firstElementChild as HTMLElement;
expect(card.classList).toContain('bg-white');
expect(card.classList).not.toContain('text-white');
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- --watch=false --include src/app/shared/logout-button.spec.ts --include src/app/features/shell/shell.spec.ts`
Expected: FAIL (`rounded-md` / `bg-white/5`).

- [ ] **Step 3: Implement**

- `logout-button.ts`: one style, `rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-pearl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:opacity-50`; remove `tone` and its comment line.
- `shell.html`: `<app-logout-button />` without `tone`.
- `garmin-status-box.ts`: each state's card `bg-white text-navy` with `hover:bg-pearl` on the links; secondary lines `text-muted`; synced dot `bg-ok` without the white ring; disconnected dot `bg-navy/30`; error dot stays `bg-coral`; focus `outline-navy`.

- [ ] **Step 4: Run the tests**

Same command. Expected: PASS.

- [ ] **Step 5: Commit** — `feat: Garmin box and logout button for the light menu`

### Task 3: Phone top bar and focus rings

**Files:**
- Modify: `frontend/src/app/features/shell/shell.html`, `frontend/src/app/features/shell/shell.spec.ts`

- [ ] **Step 1: Write the failing test**

```ts
it('shows a pearl top bar with a white Menu button on phones', () => {
  const { el } = setup(USERS.active);
  const menu = el.querySelector('button[aria-controls=mobile-nav]') as HTMLElement;
  const bar = menu.closest('div.md\\:hidden') as HTMLElement;
  expect(bar.classList).toContain('bg-pearl');
  for (const c of ['bg-white', 'border-line', 'rounded-lg', 'min-h-11', 'text-navy']) {
    expect(menu.classList).toContain(c);
  }
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npm test -- --watch=false --include src/app/features/shell/shell.spec.ts`
Expected: FAIL (`bg-navy` bar).

- [ ] **Step 3: Implement**

- Phone bar: `bg-pearl text-navy border-b border-line`; the "Menu" button `min-h-11 rounded-lg border border-line bg-white px-4 text-sm font-semibold text-navy hover:bg-pearl`; the drawer `border-t border-line`.
- Every `focus-visible:outline-coral` in `shell.html` becomes `focus-visible:outline-navy`.

- [ ] **Step 4: Run the test and the greps**

Run: `npm test -- --watch=false --include src/app/features/shell/shell.spec.ts`
Expected: PASS.
Run: `grep -rn "outline-coral\|text-white\|bg-navy\b\|white/" src/app/features/shell src/app/shared/logout-button.ts`
Expected: only the active item's `bg-navy text-white` in `shell.ts`.

- [ ] **Step 5: Commit** — `feat: pearl top bar and navy focus rings in the shell`

### Task 4: Whole-app check

- [ ] Run: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build` — Expected: all green.
- [ ] Look at the shell in the preview at 1440 and 375 px (with Orchard running, or at least the account-status page for the logout button); screenshots for the pull request.
