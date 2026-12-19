/**
 * Theme colours for code that Tailwind classes do not reach: charts drawn on a
 * canvas, map layers, inline colours. Keep in step with `--color-navy` and `--color-coral` in `src/styles.css`.
 */
export const NAVY = '#151b2c';
export const CORAL = '#ff5a4e';

/** A theme colour with transparency, e.g. navy at 35 %. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
