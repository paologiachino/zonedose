import type { GarminCurveName, GarminDaily, GarminDayDetail } from '../garmin/garmin.service';
import { hoursMinutes } from '../home/daily-summary';
import { BAND_BADGE, HRV_BADGES, num, SLEEP_LABELS } from './labels';

/** The measures with a page of their own, as they are written in its address. */
export type RecoveryMetric = 'hrv' | 'sleep' | 'body-battery' | 'heart-rate';

export interface MetricInfo {
  metric: RecoveryMetric;
  /** Short name, for the links between the pages. */
  label: string;
  /** Measured overnight: the day is the one of the awakening. */
  night: boolean;
  /** The readings within the day; null when Garmin describes none. */
  curve: GarminCurveName | null;
  curveTitle: string;
  /** What the chart of the last 30 days shows. */
  trend: 'hrv_last_night' | 'sleep_score' | 'body_battery_high' | 'resting_hr';
  trendTitle: string;
  unit: string;
}

export const METRICS: readonly MetricInfo[] = [
  {
    metric: 'hrv',
    label: 'HRV',
    night: true,
    curve: 'hrv',
    curveTitle: 'HRV nella notte',
    trend: 'hrv_last_night',
    trendTitle: 'Media della notte',
    unit: 'ms',
  },
  {
    metric: 'sleep',
    label: 'Sonno',
    night: true,
    curve: null,
    curveTitle: '',
    trend: 'sleep_score',
    trendTitle: 'Punteggio del sonno',
    unit: '/100',
  },
  {
    metric: 'body-battery',
    label: 'Body Battery',
    night: false,
    curve: 'body-battery',
    curveTitle: 'Body Battery nel giorno',
    trend: 'body_battery_high',
    trendTitle: 'Massimo del giorno',
    unit: '',
  },
  {
    metric: 'heart-rate',
    label: 'FC a riposo',
    night: false,
    curve: 'heart-rate',
    curveTitle: 'Battito nel giorno',
    trend: 'resting_hr',
    trendTitle: 'Battito a riposo',
    unit: 'bpm',
  },
];

/** One figure of the day: the value, and after it, smaller, its unit and notes. */
export interface Figure {
  label: string;
  value: string;
  note: string;
  /** A word under the value, such as the quality of the score. */
  detail?: string;
}

function figure(label: string, value: string, note = '', detail?: string): Figure {
  return value === '—'
    ? { label, value, note: '' }
    : { label, value, note, ...(detail ? { detail } : {}) };
}

/** "23:10" out of a local time without offset. */
export function clock(time: string | null): string {
  return time?.slice(11, 16) ?? '—';
}

/** A change with its sign: "+61", "−55". */
export function signed(value: number): string {
  if (value === 0) {
    return '0';
  }
  return value > 0 ? `+${num(value)}` : `−${num(-value)}`;
}

/** The HRV status, a word: a badge on the navy band, not a figure. */
export function hrvBadge(d: GarminDayDetail): { label: string; classes: string } | null {
  const badge = d.hrv_status ? HRV_BADGES[d.hrv_status] : null;
  return badge ? { label: badge.label, classes: BAND_BADGE[badge.tone] } : null;
}

function hrvFigures(d: GarminDayDetail): Figure[] {
  const band = d.hrv_balanced_low !== null && d.hrv_balanced_high !== null;
  return [
    figure('Media della notte', num(d.hrv_last_night), 'ms'),
    figure('Media 7 giorni', num(d.hrv_weekly_avg), 'ms'),
    figure('Massimo su 5 minuti', num(d.hrv_5min_high), 'ms'),
    figure('Fascia equilibrata', band ? `${d.hrv_balanced_low}–${d.hrv_balanced_high}` : '—', 'ms'),
  ];
}

function sleepFigures(d: GarminDayDetail): Figure[] {
  const quality = d.sleep_quality ? SLEEP_LABELS[d.sleep_quality] : null;
  const lowest = d.sleep_spo2_min === null ? '' : ` · minima ${d.sleep_spo2_min}\u00a0%`;
  return [
    figure('Punteggio', num(d.sleep_score), '/100', quality ?? undefined),
    figure('Durata', hoursMinutes(d.sleep_s)),
    figure('Inizio sonno', clock(d.sleep_start)),
    figure('Sveglia', clock(d.sleep_end)),
    // Not every watch measures these: no chip rather than a dash every night
    ...(d.awake_count !== null ? [figure('Risvegli', num(d.awake_count))] : []),
    ...(d.nap_s ? [figure('Pisolini', hoursMinutes(d.nap_s))] : []),
    ...(d.sleep_respiration !== null
      ? [figure('Respirazione', num(d.sleep_respiration), '/min')]
      : []),
    ...(d.sleep_hr !== null ? [figure('Battito medio', num(d.sleep_hr), 'bpm')] : []),
    ...(d.sleep_spo2_avg !== null
      ? [figure('Ossigenazione', num(d.sleep_spo2_avg), `%${lowest}`)]
      : []),
  ];
}

function batteryFigures(d: GarminDayDetail): Figure[] {
  const change = (value: number | null, sign: 1 | -1) =>
    value === null ? '—' : signed(sign * Math.abs(value));
  return [
    figure('Massimo', num(d.body_battery_high)),
    figure('Minimo', num(d.body_battery_low)),
    figure('Caricata', change(d.body_battery_charged, 1)),
    figure('Consumata', change(d.body_battery_drained, -1)),
  ];
}

/** Garmin gives no average of the resting heart rate: it is counted from the days. */
function heartFigures(d: GarminDayDetail, week: readonly GarminDaily[]): Figure[] {
  const values = week.map((w) => w.resting_hr).filter((v): v is number => v !== null);
  const average = values.length
    ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
    : null;
  return [
    figure('A riposo', num(d.resting_hr), 'bpm'),
    figure('Media 7 giorni', num(average), 'bpm'),
    figure('Minimo', num(d.hr_min), 'bpm'),
    figure('Massimo', num(d.hr_max), 'bpm'),
  ];
}

/** The figures of a day's page; `week` is the seven days ending with it. */
export function figures(
  metric: RecoveryMetric,
  day: GarminDayDetail,
  week: readonly GarminDaily[],
): Figure[] {
  switch (metric) {
    case 'hrv':
      return hrvFigures(day);
    case 'sleep':
      return sleepFigures(day);
    case 'body-battery':
      return batteryFigures(day);
    case 'heart-rate':
      return heartFigures(day, week);
  }
}

/** The band's tiles (the first four figures) and its chips (the rest), in order. */
export function splitFigures(all: readonly Figure[]): { tiles: Figure[]; chips: Figure[] } {
  return { tiles: all.slice(0, 4), chips: all.slice(4) };
}

/** The components of the sleep score seen in Garmin's answers; their list is not documented. */
const SCORES: Record<string, { label: string; percent?: boolean }> = {
  totalDuration: { label: 'Durata' },
  deepPercentage: { label: 'Sonno profondo', percent: true },
  lightPercentage: { label: 'Sonno leggero', percent: true },
  remPercentage: { label: 'Sonno REM', percent: true },
  awakeCount: { label: 'Risvegli' },
  stress: { label: 'Stress' },
  restlessness: { label: 'Irrequietezza' },
};

export interface SleepComponent {
  label: string;
  value: string;
  quality: string;
  optimal: string;
}

/** The known components of the sleep score, in our order; the optimal range only for shares of the night. */
export function sleepComponents(day: GarminDayDetail): SleepComponent[] {
  return Object.entries(SCORES).flatMap(([key, { label, percent }]) => {
    const score = day.sleep_scores.find((s) => s.key === key);
    const quality = SLEEP_LABELS[score?.quality as keyof typeof SLEEP_LABELS] ?? '';
    if (!score || (score.value === null && !quality)) {
      return [];
    }
    const range = percent && score.optimal_low !== null && score.optimal_high !== null;
    return [
      {
        label,
        quality,
        value: percent && score.value !== null ? `${num(score.value)} %` : '',
        optimal: range
          ? `ideale ${Math.round(score.optimal_low!)}–${Math.round(score.optimal_high!)} %`
          : '',
      },
    ];
  });
}

const EVENTS: Record<string, string> = {
  SLEEP: 'Sonno',
  NAP: 'Pisolino',
  ACTIVITY: 'Attività',
  RECOVERY: 'Recupero',
  STRESS: 'Stress',
};

export function eventLabel(type: string): string {
  return EVENTS[type] ?? 'Altro';
}
