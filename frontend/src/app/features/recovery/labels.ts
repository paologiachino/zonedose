import type { HrvStatus, SleepQuality } from '../garmin/garmin.service';

/** Badge text and Tailwind colours (spelled out so the build keeps them). */
export interface Badge {
  label: string;
  classes: string;
}

const NAVY_TINT = 'bg-navy/10 text-navy';
const OK_TINT = 'bg-ok/15 text-ok';
// Text on coral is navy, never white
const CORAL_TINT = 'bg-coral/20 text-navy';

export const HRV_BADGES: Record<HrvStatus, Badge | null> = {
  BALANCED: { label: 'Bilanciato', classes: OK_TINT },
  UNBALANCED: { label: 'Sbilanciato', classes: NAVY_TINT },
  LOW: { label: 'Basso', classes: NAVY_TINT },
  POOR: { label: 'Scarso', classes: CORAL_TINT },
  NONE: null,
};

export const SLEEP_LABELS: Record<SleepQuality, string> = {
  EXCELLENT: 'Ottimo',
  GOOD: 'Buono',
  FAIR: 'Discreto',
  POOR: 'Scarso',
};

/** Italian digits (11.482), or a dash when missing. */
export function num(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toLocaleString('it-IT');
}
