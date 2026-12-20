/** A figure of the activity page: a label and its value, already formatted. */
export interface Figure {
  label: string;
  value: string;
}

/** The band's four figures, by their label on the page, and the shorter label they take there. */
const BAND: readonly [string, string][] = [
  ['Distanza', 'Distanza'],
  ['Durata', 'Durata'],
  ['Frequenza cardiaca media', 'FC media'],
  ['Dislivello positivo', 'Dislivello'],
];
const TILES = 4;
/** Enough points for a line drawn across the band, few enough to stay light. */
const MAX_POINTS = 200;

/**
 * The figures of the navy band and the rest. The band shows distance,
 * duration, average heart rate and elevation gain when the activity has them;
 * an activity without some of them (a gym workout) fills the band with its
 * first other figures. Every figure not in the band stays for "Altri dati".
 */
export function bandFigures(figures: readonly Figure[]): { tiles: Figure[]; rest: Figure[] } {
  const chosen = BAND.flatMap(([label, short]) => {
    const found = figures.find((f) => f.label === label);
    return found ? [{ figure: found, label: short }] : [];
  });
  const others = figures.filter((f) => !chosen.some((c) => c.figure === f));
  const fill = others.slice(0, Math.max(0, TILES - chosen.length));
  return {
    tiles: [
      ...chosen.map((c) => ({ label: c.label, value: c.figure.value })),
      ...fill.map((f) => ({ ...f })),
    ],
    rest: others.filter((f) => !fill.includes(f)),
  };
}

/**
 * The elevation profile as an SVG path across `width` × `height`, lowest point
 * at the bottom: a decorative line along the band. Points are spaced by their
 * place in the track; gaps are skipped. Null with fewer than two altitudes.
 */
export function bandProfilePath(
  altitude: readonly (number | null)[],
  width: number,
  height: number,
): string | null {
  const present = altitude.flatMap((a, i) => (a === null ? [] : [i]));
  if (present.length < 2) {
    return null;
  }
  const step = Math.max(1, (present.length - 1) / (MAX_POINTS - 1));
  const kept: number[] = [];
  for (let k = 0; Math.round(k) < present.length; k += step) {
    kept.push(present[Math.round(k)]);
  }
  if (kept.at(-1) !== present.at(-1)) {
    kept[kept.length - 1] = present.at(-1)!;
  }
  const values = kept.map((i) => altitude[i]!);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low;
  const last = altitude.length - 1;
  const round = (v: number) => String(Math.round(v * 10) / 10);
  return kept
    .map((i, k) => {
      const x = (i / last) * width;
      const y = span === 0 ? height / 2 : (1 - (values[k] - low) / span) * height;
      return `${k === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`;
    })
    .join('');
}

/**
 * A formatted figure split into its number and its unit ("14,00 km" → "14,00"
 * and "km"), so a tile can draw the unit small beside the number instead of
 * letting it wrap onto a line of its own. A value without a space stays whole.
 */
export function splitUnit(text: string): { value: string; unit: string | undefined } {
  const space = text.lastIndexOf(' ');
  return space < 0
    ? { value: text, unit: undefined }
    : { value: text.slice(0, space), unit: text.slice(space + 1) };
}
