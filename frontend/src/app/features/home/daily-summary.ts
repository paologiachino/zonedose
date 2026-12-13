import type { GarminDaily, HrvStatus, SleepQuality } from '../garmin/garmin.service';

/** Days the dashboard can show. */
export type Period = 7 | 30 | 90;

/** A value and the day it comes from. */
export interface Dated {
  value: number;
  date: string;
}

/** What the dashboard cards show; null wherever the data has nothing. */
export interface DashboardSummary {
  hrv: {
    lastNight: Dated | null;
    status: HrvStatus | null;
    weeklyAvg: number | null;
    low: number | null;
    high: number | null;
  };
  sleep: {
    score: Dated | null;
    quality: SleepQuality | null;
    total_s: number | null;
    deep_s: number | null;
    light_s: number | null;
    rem_s: number | null;
    awake_s: number | null;
  };
  bodyBattery: {
    high: Dated | null;
    charged: number | null;
    low: Dated | null;
    drained: number | null;
  };
  restingHr: { value: Dated | null; periodAvg: number | null; delta: number | null };
  stress: Dated | null;
  steps: Dated | null;
  vo2max: Dated | null;
}

/** The browser's local calendar day as yyyy-MM-dd (never toISOString, which is UTC). */
export function localDate(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** yyyy-MM-dd as a local date at midnight (new Date('2026-12-01') would be UTC). */
export function parseLocal(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The day `days` after a date (before it, when negative), by calendar days. */
export function addDays(date: string, days: number): string {
  const d = parseLocal(date);
  return localDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** Every calendar day from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    out.push(date);
  }
  return out;
}

/** The last `days` days up to and including today, stepping by calendar days (safe across DST). */
export function periodRange(days: Period, today: Date): { from: string; to: string } {
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
  return { from: localDate(from), to: localDate(today) };
}

const SHORT_DATE = new Intl.DateTimeFormat('it-IT', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** A short date such as "mar 1 dic". */
export function shortDate(date: string): string {
  return SHORT_DATE.format(parseLocal(date)).replace(/[.,]/g, '');
}

/** 27120 s -> "7h 32m"; under an hour "45m"; null -> "—". */
export function hoursMinutes(seconds: number | null): string {
  if (seconds === null) {
    return '—';
  }
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** "oggi", "ieri", otherwise a short date such as "mar 1 dic". */
export function dayLabel(date: string, today: string): string {
  if (date === today) {
    return 'oggi';
  }
  const t = parseLocal(today);
  if (date === localDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1))) {
    return 'ieri';
  }
  return shortDate(date);
}

type NumericKey = {
  [K in keyof GarminDaily]: GarminDaily[K] extends number | null ? K : never;
}[keyof GarminDaily];

/** The latest day (of those accepted by `eligible`) where `key` is not null. */
function latestWith(
  days: readonly GarminDaily[],
  key: NumericKey,
  eligible: (d: GarminDaily) => boolean = () => true,
): GarminDaily | null {
  let found: GarminDaily | null = null;
  for (const d of days) {
    if (d[key] !== null && eligible(d) && (found === null || d.date > found.date)) {
      found = d;
    }
  }
  return found;
}

function dated(day: GarminDaily | null, key: NumericKey): Dated | null {
  const value = day?.[key];
  return day && value !== null && value !== undefined ? { value, date: day.date } : null;
}

/**
 * Overnight values come from the latest day that has them (today included);
 * daily totals from the latest day before `today`, never today's partial row.
 * Companion values come from the same day as their headline value.
 */
export function summarize(days: readonly GarminDaily[], today: string): DashboardSummary {
  const before = (d: GarminDaily) => d.date < today;

  const hrvDay = latestWith(days, 'hrv_last_night');
  const sleepDay = latestWith(days, 'sleep_score');
  const highDay = latestWith(days, 'body_battery_high');
  const lowDay = latestWith(days, 'body_battery_low', before);
  const restingDay = latestWith(days, 'resting_hr');

  const others = days.filter((d) => d.date !== restingDay?.date && d.resting_hr !== null);
  const periodAvg = others.length
    ? Math.round(others.reduce((sum, d) => sum + (d.resting_hr ?? 0), 0) / others.length)
    : null;
  const restingValue = dated(restingDay, 'resting_hr');

  return {
    hrv: {
      lastNight: dated(hrvDay, 'hrv_last_night'),
      status: hrvDay?.hrv_status ?? null,
      weeklyAvg: hrvDay?.hrv_weekly_avg ?? null,
      low: hrvDay?.hrv_balanced_low ?? null,
      high: hrvDay?.hrv_balanced_high ?? null,
    },
    sleep: {
      score: dated(sleepDay, 'sleep_score'),
      quality: sleepDay?.sleep_quality ?? null,
      total_s: sleepDay?.sleep_s ?? null,
      deep_s: sleepDay?.deep_sleep_s ?? null,
      light_s: sleepDay?.light_sleep_s ?? null,
      rem_s: sleepDay?.rem_sleep_s ?? null,
      awake_s: sleepDay?.awake_s ?? null,
    },
    bodyBattery: {
      high: dated(highDay, 'body_battery_high'),
      charged: highDay?.body_battery_charged ?? null,
      low: dated(lowDay, 'body_battery_low'),
      drained: lowDay?.body_battery_drained ?? null,
    },
    restingHr: {
      value: restingValue,
      periodAvg: restingValue ? periodAvg : null,
      delta: restingValue && periodAvg !== null ? restingValue.value - periodAvg : null,
    },
    stress: dated(latestWith(days, 'stress_avg', before), 'stress_avg'),
    steps: dated(latestWith(days, 'steps', before), 'steps'),
    vo2max: dated(latestWith(days, 'vo2max'), 'vo2max'),
  };
}

/** One entry per calendar day from `from` to `to`, null for days without a row. */
export function seriesByDay(
  days: readonly GarminDaily[],
  key: keyof GarminDaily,
  from: string,
  to: string,
): (number | null)[] {
  const byDate = new Map(days.map((d) => [d.date, d[key]]));
  const start = parseLocal(from);
  const out: (number | null)[] = [];
  for (let n = 0; ; n++) {
    const date = localDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + n));
    if (date > to) {
      break;
    }
    const value = byDate.get(date);
    out.push(typeof value === 'number' ? value : null);
  }
  return out;
}
