/**
 * Theme colours for code that Tailwind classes do not reach: charts drawn on a
 * canvas, map layers, inline colours. Keep in step with `--color-navy` and `--color-coral` in `src/styles.css`.
 */
export const NAVY = '#151b2c';
export const CORAL = '#ff5a4e';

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
