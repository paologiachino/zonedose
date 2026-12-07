import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SessionService } from '../../core/session/session.service';
import { PageHeader } from '../../shared/page-header';
import {
  activityTypeLabel,
  formatDistance,
  formatDuration,
  SPORT_LABELS,
} from '../activities/format';
import { GarminStatusStore } from '../garmin/garmin-status.store';
import {
  GarminActivity,
  GarminDaily,
  GarminService,
  HrvStatus,
  SleepQuality,
} from '../garmin/garmin.service';
import {
  Dated,
  dayLabel,
  localDate,
  Period,
  periodRange,
  seriesByDay,
  summarize,
} from './daily-summary';
import { HrvTrend } from './hrv-trend';
import { MetricCard } from './metric-card';
import { SleepBars, SleepNight } from './sleep-bars';
import { Sparkline } from './sparkline';

/** The greeting for a local hour: morning 5–11, afternoon 12–17, evening otherwise. */
export function greeting(hour: number): 'Buongiorno' | 'Buon pomeriggio' | 'Buonasera' {
  if (hour >= 5 && hour < 12) {
    return 'Buongiorno';
  }
  return hour >= 12 && hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
}

/** Badge text and Tailwind colours (spelled out so the build keeps them). */
interface Badge {
  label: string;
  classes: string;
}

const NAVY_TINT = 'bg-navy/10 text-navy';
const OK_TINT = 'bg-ok/15 text-ok';
// Text on coral is navy, never white
const CORAL_TINT = 'bg-coral/20 text-navy';

const HRV_BADGES: Record<HrvStatus, Badge | null> = {
  BALANCED: { label: 'Bilanciato', classes: OK_TINT },
  UNBALANCED: { label: 'Sbilanciato', classes: NAVY_TINT },
  LOW: { label: 'Basso', classes: NAVY_TINT },
  POOR: { label: 'Scarso', classes: CORAL_TINT },
  NONE: null,
};

const SLEEP_LABELS: Record<SleepQuality, string> = {
  EXCELLENT: 'Ottimo',
  GOOD: 'Buono',
  FAIR: 'Discreto',
  POOR: 'Scarso',
};

/** Sleep stages of the card's bar, deepest first, in the trend chart's colours. */
const STAGES = [
  { key: 'deep_s', label: 'profondo', classes: 'bg-navy' },
  { key: 'light_s', label: 'leggero', classes: 'bg-navy/35' },
  { key: 'rem_s', label: 'REM', classes: 'bg-navy/70' },
  { key: 'awake_s', label: 'sveglio', classes: 'bg-coral' },
] as const;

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

/** Italian digits (11.482), or a dash when missing. */
function num(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toLocaleString('it-IT');
}

/** Every calendar day from `from` to `to`, inclusive (yyyy-MM-dd, local). */
function datesBetween(from: string, to: string): string[] {
  const [y, m, d] = from.split('-').map(Number);
  const out: string[] = [];
  for (let n = 0; ; n++) {
    const date = localDate(new Date(y, m - 1, d + n));
    if (date > to) {
      return out;
    }
    out.push(date);
  }
}

/** One answer of GET /api/garmin/daily and the period it was asked for. */
interface DailyData {
  period: Period;
  from: string;
  to: string;
  today: string;
  days: GarminDaily[];
}

/**
 * The dashboard: recovery cards (HRV, sleep, Body Battery, resting HR) over a
 * chosen period, two trend charts and the last activities. Nothing is asked
 * before the Garmin status says there is a connection.
 */
@Component({
  selector: 'app-home',
  imports: [RouterLink, PageHeader, MetricCard, Sparkline, HrvTrend, SleepBars],
  templateUrl: './home.html',
})
export class Home {
  private readonly session = inject(SessionService);
  private readonly api = inject(GarminService);
  protected readonly garmin = inject(GarminStatusStore);

  protected readonly periods: readonly Period[] = [7, 30, 90];
  readonly period = signal<Period>(7);

  protected readonly heading = computed(() => {
    const name = this.session.user()?.display_name?.split(' ')[0];
    const hello = greeting(new Date().getHours());
    return name ? `${hello}, ${name}` : hello;
  });

  /** The latest daily answer; it stays on screen (faded) while another period loads. */
  protected readonly daily = signal<DailyData | null>(null);
  protected readonly dailyLoading = signal(false);
  protected readonly dailyFailed = signal(false);
  /** Each daily request gets a number: only the answer to the latest one is shown. */
  private dailyRequest = 0;

  protected readonly activities = signal<GarminActivity[] | null>(null);
  protected readonly activitiesFailed = signal(false);
  private activitiesAsked = false;

  /**
   * Data is asked with a connection (also when its last sync failed) and when
   * the status cannot be read: the sections then show their own errors. A
   * computed so that a change between 'synced' and 'error' asks nothing again.
   */
  private readonly ready = computed(() => {
    const state = this.garmin.state();
    return state === 'synced' || state === 'error' || state === 'unavailable';
  });

  constructor() {
    void this.garmin.load();
    // Runs once the connection is known, then on each period change
    effect(() => {
      const period = this.period();
      if (!this.ready()) {
        return;
      }
      untracked(() => {
        void this.loadDaily(period);
        if (!this.activitiesAsked) {
          this.activitiesAsked = true;
          void this.loadActivities();
        }
      });
    });
  }

  protected choose(period: Period): void {
    this.period.set(period);
  }

  private async loadDaily(period: Period): Promise<void> {
    const request = ++this.dailyRequest;
    const now = new Date();
    const { from, to } = periodRange(period, now);
    this.dailyLoading.set(true);
    try {
      const days = await this.api.daily(from, to);
      if (request === this.dailyRequest) {
        this.daily.set({ period, from, to, today: localDate(now), days });
        this.dailyFailed.set(false);
      }
    } catch {
      if (request === this.dailyRequest) {
        this.dailyFailed.set(true);
      }
    } finally {
      if (request === this.dailyRequest) {
        this.dailyLoading.set(false);
      }
    }
  }

  private async loadActivities(): Promise<void> {
    try {
      this.activities.set(await this.api.activities(5));
    } catch {
      this.activitiesFailed.set(true);
    }
  }

  protected readonly summary = computed(() => {
    const data = this.daily();
    return data ? summarize(data.days, data.today) : null;
  });

  protected readonly dates = computed(() => {
    const data = this.daily();
    return data ? datesBetween(data.from, data.to) : [];
  });

  protected readonly hrvSeries = computed(() => this.series('hrv_last_night'));
  protected readonly batterySeries = computed(() => this.series('body_battery_high'));
  protected readonly restingSeries = computed(() => this.series('resting_hr'));

  protected readonly nights = computed<SleepNight[]>(() => {
    const byDate = new Map((this.daily()?.days ?? []).map((d) => [d.date, d]));
    return this.dates().map((date) => {
      const d = byDate.get(date);
      return {
        date,
        deep_s: d?.deep_sleep_s ?? null,
        light_s: d?.light_sleep_s ?? null,
        rem_s: d?.rem_sleep_s ?? null,
        awake_s: d?.awake_s ?? null,
      };
    });
  });

  protected readonly hrvBadge = computed(() => {
    const status = this.summary()?.hrv.status;
    return status ? HRV_BADGES[status] : null;
  });

  protected readonly sleepBadge = computed(() => {
    const quality = this.summary()?.sleep.quality;
    return quality ? SLEEP_LABELS[quality] : null;
  });

  /** The card's stage bar: the stages present, as shares of their sum; empty when none. */
  protected readonly sleepStages = computed(() => {
    const sleep = this.summary()?.sleep;
    if (!sleep) {
      return [];
    }
    const present = STAGES.flatMap((s) => {
      const seconds = sleep[s.key];
      return seconds !== null && seconds > 0 ? [{ ...s, seconds }] : [];
    });
    const total = present.reduce((sum, s) => sum + s.seconds, 0);
    return present.map((s) => ({ ...s, percent: (s.seconds / total) * 100 }));
  });

  protected readonly hrvDetail = computed(() => {
    const hrv = this.summary()?.hrv;
    if (!hrv?.lastNight) {
      return '—';
    }
    const band = hrv.low !== null && hrv.high !== null ? `${hrv.low}–${hrv.high}` : '—';
    return `media 7g ${num(hrv.weeklyAvg)} · fascia ${band} · ${this.dayOf(hrv.lastNight)}`;
  });

  protected readonly sleepDetail = computed(() => {
    const sleep = this.summary()?.sleep;
    if (!sleep?.score) {
      return '—';
    }
    return [
      hoursMinutes(sleep.total_s),
      `profondo ${hoursMinutes(sleep.deep_s)}`,
      `REM ${hoursMinutes(sleep.rem_s)}`,
      this.dayOf(sleep.score),
    ].join(' · ');
  });

  protected readonly batteryDetail = computed(() => {
    const battery = this.summary()?.bodyBattery;
    if (!battery?.low) {
      return '—';
    }
    return `minimo ${battery.low.value} · consumata ${num(battery.drained)} · ${this.dayOf(battery.low)}`;
  });

  protected readonly restingDetail = computed(() => {
    const resting = this.summary()?.restingHr;
    const data = this.daily();
    if (!resting?.value || !data) {
      return '—';
    }
    return `media ${data.period}g ${num(resting.periodAvg)} · ${this.dayOf(resting.value)}`;
  });

  /** Lower resting HR than usual reads as good (ok colour); higher stays neutral. */
  protected readonly restingDelta = computed(() => {
    const delta = this.summary()?.restingHr.delta;
    if (delta === null || delta === undefined) {
      return null;
    }
    if (delta < 0) {
      return { text: `↓ ${-delta}`, classes: 'text-ok' };
    }
    return { text: delta > 0 ? `↑ ${delta}` : '= 0', classes: 'text-navy/70' };
  });

  protected readonly chips = computed(() => {
    const s = this.summary();
    return [
      { label: 'Stress medio', value: s?.stress ?? null },
      { label: 'Passi', value: s?.steps ?? null },
      { label: 'VO2max', value: s?.vo2max ?? null },
    ];
  });

  protected readonly num = num;
  protected readonly duration = formatDuration;
  protected readonly distance = formatDistance;

  /** "oggi", "ieri" or a short date, for the day a value comes from. */
  protected dayOf(value: Dated | null): string {
    const data = this.daily();
    return value && data ? dayLabel(value.date, data.today) : '';
  }

  protected activityName(a: GarminActivity): string {
    return a.name || (a.type ? activityTypeLabel(a.type) : SPORT_LABELS[a.sport]);
  }

  protected activityDate(a: GarminActivity): string {
    return dayLabel(localDate(new Date(a.start_time)), localDate(new Date()));
  }

  /** A whole number with its unit, or a dash. */
  protected measure(value: number | null, unit: string): string {
    return value === null ? '—' : `${Math.round(value)} ${unit}`;
  }

  private series(key: keyof GarminDaily): (number | null)[] {
    const data = this.daily();
    return data ? seriesByDay(data.days, key, data.from, data.to) : [];
  }
}
