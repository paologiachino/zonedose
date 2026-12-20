import type { HrvStatus, SleepQuality } from '../garmin/garmin.service';

/** Badge text and Tailwind colours (spelled out so the build keeps them). */
export interface Badge {
  label: string;
  classes: string;
  /** What the badge says, for surfaces with their own colours (the dashboard's navy band). */
  tone: 'ok' | 'neutral' | 'alert';
}

const NAVY_TINT = 'bg-navy/10 text-navy';
const OK_TINT = 'bg-ok/15 text-ok';
// Text on coral is navy, never white
const CORAL_TINT = 'bg-coral/20 text-navy';

export const HRV_BADGES: Record<HrvStatus, Badge | null> = {
  BALANCED: { label: 'Bilanciato', classes: OK_TINT, tone: 'ok' },
  UNBALANCED: { label: 'Sbilanciato', classes: NAVY_TINT, tone: 'neutral' },
  LOW: { label: 'Basso', classes: NAVY_TINT, tone: 'neutral' },
  POOR: { label: 'Scarso', classes: CORAL_TINT, tone: 'alert' },
  NONE: null,
};

/** Badge colours on the navy band, by what the badge says (text on coral is navy, never white). */
export const BAND_BADGE: Record<Badge['tone'], string> = {
  ok: 'bg-ok-glow/16 text-ok-on-navy',
  neutral: 'bg-white/10 text-white',
  alert: 'bg-coral text-navy',
};

export const SLEEP_LABELS: Record<SleepQuality, string> = {
  EXCELLENT: 'Ottimo',
  GOOD: 'Buono',
  FAIR: 'Discreto',
  POOR: 'Scarso',
};

/** Italian digits (1.482, 11.482, 54,3), or a dash when missing. */
export function num(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '—';
  }
  // Intl leaves four-digit numbers ungrouped in Italian (1482): add the dot there too
  return value.toLocaleString('it-IT').replace(/^(-?\d)(\d{3})(?=,|$)/, '$1.$2');
}
