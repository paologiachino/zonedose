/**
 * Theme colours for code that Tailwind classes do not reach: charts drawn on a
 * canvas, map layers, inline colours. Keep in step with `--color-navy` and `--color-coral` in `src/styles.css`.
 */
export const NAVY = '#151b2c';
export const CORAL = '#ff5a4e';
/** Coral for thin marks on white. */
export const CORAL_DEEP = '#b42e25';

/** Colours of the dashboard's navy band (`--color-*` in `src/styles.css`). */
export const CORAL_SOFT = '#ffa79f';
export const SLEEP_REM = '#7f8aa8';
export const SLEEP_AWAKE = '#e6e3dc';
export const MUTED_ON_NAVY = '#b3b8c6';
export const NAVY_TRACK = '#232c45';
export const WHITE = '#ffffff';

/** A theme colour with transparency, e.g. navy at 35 %. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Light grid lines and muted axis labels for charts on paper. */
export const GRID = '#ece7dc';
export const MUTED = '#6b6558';

/** The first and second series in a chart, e.g. two activities compared. */
export const SERIES = { first: NAVY, second: CORAL } as const;

/** Navy laid over white at each opacity, as solid colours: zone shades. */
export function zoneRamp(alphas: readonly number[]): string[] {
  const n = parseInt(NAVY.slice(1), 16);
  const navy = [n >> 16, (n >> 8) & 255, n & 255];
  return alphas.map(
    (a) =>
      '#' +
      navy
        .map((c) =>
          Math.round(255 - (255 - c) * a)
            .toString(16)
            .padStart(2, '0'),
        )
        .join(''),
  );
}

/** Heart rate zones, Z1 lightest, Z5 full navy. */
export const HR_ZONE_RAMP: readonly string[] = zoneRamp([0.25, 0.42, 0.6, 0.8, 1]);
/** Power zones, Z1 lightest, Z7 full navy. */
export const POWER_ZONE_RAMP: readonly string[] = zoneRamp([0.2, 0.32, 0.45, 0.58, 0.72, 0.86, 1]);
