# Training effect card — design

Date: 2026-12-08 · Status: approved (2026-12-08)

## Intent

Paolo wants the activity page's training figures to read like the summary a
sports watch shows after a workout: the main benefit first, in colour, then
the aerobic and anaerobic effect as big numbers and the load. Same data as
today (`detail.training`); only the presentation changes. The layout is the
inspiration, not the watch's look or brand.

## Design

- A dark card (theme navy `#141b2d`, white text) replaces the five equal
  boxes of the "Allenamento" section:
  - title "Effetto allenamento" in small caps;
  - a full-width pill with the main benefit (`trainingEffectLabel`), coloured
    by benefit;
  - two columns "Aerobico" / "Anaerobico" with the effects as big numbers
    (one decimal, `formatNumber(v, '', 1)`), "—" when missing;
  - "Carico N" below, left out when there is no load;
  - a small "VO2 max N" line at the bottom, only when present.
- Pill colours by Garmin label:
  RECOVERY `#C0C0C0`, BASE `#66B2FF`, TEMPO `#E0A030`,
  LACTATE_THRESHOLD `#FF9933`, VO2MAX `#CC0000`,
  ANAEROBIC_CAPACITY and SPEED `#B266FF`, NO_BENEFIT and unknown `#475569`.
  Navy text on the light pills (grey, azure, amber, orange) and on violet
  (white on it is about 3:1), white on red and the neutral slate.
- No pill when there is no benefit label; no card when every figure is
  missing (as today).
- Accessible: the card is a `section` with a heading; numbers keep their
  labels as text.

## Approaches

- A dedicated `TrainingEffectCard` component fed by `detail.training`
  (chosen): self-contained, testable on its own.
- Restyling the existing `dl` of figures in the page template: keeps the
  generic "figure" boxes but cannot hold the pill and the big-number layout
  without special cases.

## Non-goals

- Charts, other sections, backend.
