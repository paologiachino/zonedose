/**
 * The dashboard's training block, computed in the browser from the period's
 * activities (GET /api/garmin/activities): totals, distance per day or week,
 * time per sport. Pure, so the arithmetic is tested without Angular.
 */

import type { GarminActivity, Sport } from '../garmin/garmin.service';
import { addDays, datesBetween, localDate, parseLocal } from './daily-summary';

/** One bar of "Distanza per giorno": a day (7 days) or a Monday-to-Sunday week (30 and 90). */
export interface TrainingBar {
  /** The day, or the week's Monday, as yyyy-MM-dd. */
  key: string;
  label: string;
  meters: number;
  /** Today, or the week holding today: drawn in coral. */
  current: boolean;
}

/** The time spent on one sport, and its share of the longest. */
export interface SportTime {
  sport: Sport;
  seconds: number;
  percent: number;
}

export interface TrainingSummary {
  distanceM: number;
  elevationM: number;
  /** Sum of `duration_s`: elapsed time, pauses included. */
  durationS: number;
  count: number;
  /** Distinct local days with at least one activity. */
  activeDays: number;
  /** Days in the period. */
  days: number;
  /** True when the bars are weeks. */
  weekly: boolean;
  bars: TrainingBar[];
  bySport: SportTime[];
}

const WEEKDAY = new Intl.DateTimeFormat('it-IT', { weekday: 'short' });
const DAY_MONTH = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' });

/** Up to a week the bars are days; beyond it, weeks. */
const DAILY_UP_TO = 7;

/** The Monday of the week holding a date (weeks run Monday to Sunday). */
function monday(date: string): string {
  const weekday = (parseLocal(date).getDay() + 6) % 7;
  return addDays(date, -weekday);
}

export function summarizeTraining(
  activities: readonly GarminActivity[],
  from: string,
  to: string,
  today: string,
): TrainingSummary {
  const days = datesBetween(from, to);
  const weekly = days.length > DAILY_UP_TO;
  const bucketOf = (day: string) => (weekly ? monday(day) : day);

  const bars = new Map<string, TrainingBar>();
  for (const day of days) {
    const key = bucketOf(day);
    if (!bars.has(key)) {
      const date = parseLocal(key);
      bars.set(key, {
        key,
        label: (weekly ? DAY_MONTH : WEEKDAY).format(date).replace(/[.,]/g, ''),
        meters: 0,
        current: key === bucketOf(today),
      });
    }
  }

  let distanceM = 0;
  let elevationM = 0;
  let durationS = 0;
  let count = 0;
  const activeDays = new Set<string>();
  const bySport = new Map<Sport, number>();
  for (const a of activities) {
    // The local calendar day the activity started on: 00:30 belongs to that day, not the one before
    const day = localDate(new Date(a.start_time));
    if (day < from || day > to) {
      continue;
    }
    count++;
    activeDays.add(day);
    distanceM += a.distance_m ?? 0;
    elevationM += a.elevation_gain_m ?? 0;
    durationS += a.duration_s ?? 0;
    const bar = bars.get(bucketOf(day));
    if (bar) {
      bar.meters += a.distance_m ?? 0;
    }
    if (a.duration_s) {
      bySport.set(a.sport, (bySport.get(a.sport) ?? 0) + a.duration_s);
    }
  }

  const longest = Math.max(0, ...bySport.values());
  return {
    distanceM,
    elevationM,
    durationS,
    count,
    activeDays: activeDays.size,
    days: days.length,
    weekly,
    bars: [...bars.values()],
    bySport: [...bySport.entries()]
      .map(([sport, seconds]) => ({ sport, seconds, percent: (seconds / longest) * 100 }))
      .sort((a, b) => b.seconds - a.seconds),
  };
}

/** A whole number with a dot every three digits, also at four digits (Intl leaves 2340 ungrouped in Italian). */
function whole(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
const ONE_DECIMAL = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });

/** 154321 m -> "154 km"; under 10 km one decimal, "8,5 km". */
export function formatKm(meters: number): string {
  const km = meters / 1000;
  return `${km < 10 ? ONE_DECIMAL.format(km) : whole(km)} km`;
}

/** 2340 -> "2.340 m". */
export function formatMeters(meters: number): string {
  return `${whole(meters)} m`;
}
