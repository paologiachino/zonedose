# Training effect card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The activity page's training figures as one dark card: benefit pill, aerobic/anaerobic big numbers, load, VO2 max.

**Architecture:** A standalone `TrainingEffectCard` component with a `training` input (the `GarminActivityDetail['training']` shape); a pure `effectColours(label)` in `format.ts` for the pill.

**Tech Stack:** Angular 22, Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-training-effect-card-design.md`

## Global Constraints

- Colours exactly as the spec; navy `#141b2d` card, white text.
- UI text Italian. Synthetic data in tests.
- Green on, in `frontend/`: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`.

## Review Focus

- Only some figures present (no anaerobic, no load, no label): "—" for the effects, load and VO2 lines and pill left out.
- An unknown Garmin label: pill shown with its text and the neutral colour.

### Task 1: Training effect card

**Files:**
- Modify: `frontend/src/app/features/activities/format.ts` (`effectColours`)
- Create: `frontend/src/app/features/activities/training-effect-card.ts`
- Modify: `activity-detail.ts`, `activity-detail.html` (replace the training `dl`)
- Test: `format.spec.ts`, `training-effect-card.spec.ts`, `activities.spec.ts`

**Interfaces:**
- Produces: `effectColours(label: string | null): { background: string; text: string }`; `<app-training-effect-card [training]="t" />`.

- [ ] **Step 1: Failing tests**:
  - `effectColours('TEMPO')` → `{ background: '#E0A030', text: '#141b2d' }`; `'VO2MAX'` → `#CC0000` with white text; `'SPEED'` and `'ANAEROBIC_CAPACITY'` → `#B266FF`; `'SOMETHING_NEW'` and `'NO_BENEFIT'` → `#475569`.
  - Card: title "Effetto allenamento"; pill text "Tempo" with background `#E0A030`; "Aerobico" "4,5", "Anaerobico" "1,2"; "Carico 120"; "VO2 max 52".
  - Card with only aerobic 3.0: "—" for anaerobic, no pill, no "Carico", no "VO2 max".
  - Page: the detail shows `app-training-effect-card` with the benefit (existing test data).
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/activities` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Global Constraints command → PASS.
- [ ] **Step 5: Commit** `feat: training effect card on the activity page`; open the PR to `staging`.
