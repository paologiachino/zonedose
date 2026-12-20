import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SessionService } from '../../core/session/session.service';
import { ChipGroup, ChipOption, OptionValue } from '../../shared/ui/chip-group';
import { FigureTile } from '../../shared/ui/figure-tile';
import { PageBand } from '../../shared/ui/page-band';
import { SegmentedControl } from '../../shared/ui/segmented-control';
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
  GarminSport,
  Sport,
} from '../garmin/garmin.service';
import { Badge, HRV_BADGES, num, SLEEP_LABELS } from '../recovery/labels';
import type { RecoveryMetric } from '../recovery/metrics';
import {
  Dated,
  datesBetween,
  dayLabel,
  hoursMinutes,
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
import {
  formatKm,
  formatMeters,
  summarizeTraining,
  TrainingBar,
  TrainingSummary,
} from './training-summary';

/** The greeting for a local hour: morning 5–11, afternoon 12–17, evening otherwise. */
export function greeting(hour: number): 'Buongiorno' | 'Buon pomeriggio' | 'Buonasera' {
  if (hour >= 5 && hour < 12) {
    return 'Buongiorno';
  }
  return hour >= 12 && hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
}

/** Sleep stages of the card's bar, deepest first, in the trend chart's colours. */
const STAGES = [
  { key: 'deep_s', label: 'profondo', classes: 'bg-coral' },
  { key: 'light_s', label: 'leggero', classes: 'bg-coral-soft' },
  { key: 'rem_s', label: 'REM', classes: 'bg-sleep-rem' },
  { key: 'awake_s', label: 'sveglio', classes: 'bg-sleep-awake' },
] as const;

/** Badge colours on the navy band, by what the badge says (text on coral is navy, never white). */
export const BAND_BADGE: Record<Badge['tone'], string> = {
  ok: 'bg-ok-glow/16 text-ok-on-navy',
  neutral: 'bg-white/10 text-white',
  alert: 'bg-coral text-navy',
};

/** One answer of GET /api/garmin/daily and the period it was asked for. */
interface DailyData {
  period: Period;
  from: string;
  to: string;
  today: string;
  days: GarminDaily[];
}

/** The period's activities for the training block, and what they were asked for. */
interface TrainingData {
  from: string;
  to: string;
  today: string;
  activities: GarminActivity[];
}

/** Height of the tallest distance bar, in px; an empty day keeps a 4 px stub. */
const BAR_MAX_PX = 140;

/** The most the API gives in one page: a full page means there may be more. */
const PAGE = 200;

/**
 * The dashboard: recovery cards (HRV, sleep, Body Battery, resting HR) and two
 * trend charts over a chosen period, then the training block for that period
 * and a chosen sport. Nothing is asked before the Garmin status says there is
 * a connection.
 */
@Component({
  selector: 'app-home',
  imports: [
    RouterLink,
    PageBand,
    SegmentedControl,
    ChipGroup,
    FigureTile,
    MetricCard,
    Sparkline,
    HrvTrend,
    SleepBars,
  ],
  templateUrl: './home.html',
})
export class Home {
  private readonly session = inject(SessionService);
  private readonly api = inject(GarminService);
  protected readonly garmin = inject(GarminStatusStore);

  protected readonly periods: readonly Period[] = [7, 30, 90];
  protected readonly periodOptions = this.periods.map((p) => ({ value: p, label: `${p} giorni` }));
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

  /** The sport of the training block; null is every sport. */
  readonly sport = signal<Sport | null>(null);
  /** The user's sports for the filter; empty until known, or when they cannot be read. */
  protected readonly sports = signal<GarminSport[]>([]);
  private sportsAsked = false;

  private readonly trainingData = signal<TrainingData | null>(null);
  protected readonly trainingFailed = signal(false);
  protected readonly trainingLoading = signal(false);
  private trainingRequest = 0;

  /** The five latest activities of the chosen sport, whatever the period. */
  protected readonly latest = signal<GarminActivity[] | null>(null);
  protected readonly latestFailed = signal(false);
  private latestRequest = 0;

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
        if (!this.sportsAsked) {
          this.sportsAsked = true;
          void this.loadSports();
        }
      });
    });
    // The training block follows both the period and the sport
    effect(() => {
      const period = this.period();
      const sport = this.sport();
      if (this.ready()) {
        untracked(() => void this.loadTraining(period, sport));
      }
    });
    effect(() => {
      const sport = this.sport();
      if (this.ready()) {
        untracked(() => void this.loadLatest(sport));
      }
    });
  }

  protected choose(period: Period): void {
    this.period.set(period);
  }

  protected chooseSport(sport: Sport | null): void {
    this.sport.set(sport);
  }

  /** The segmented control hands back one of `periodOptions`' values. */
  protected choosePeriod(value: OptionValue): void {
    this.choose(value as Period);
  }

  /** The chip group hands back `null` ("Tutti gli sport") or one of the user's sports. */
  protected chooseSportValue(value: OptionValue): void {
    this.chooseSport(value as Sport | null);
  }

  protected readonly sportOptions = computed((): ChipOption[] => [
    { value: null, label: 'Tutti gli sport' },
    ...this.sports().map((s) => ({ value: s.sport, label: SPORT_LABELS[s.sport] })),
  ]);

  protected readonly sportLabels = SPORT_LABELS;
  protected readonly km = formatKm;
  protected readonly metres = formatMeters;
  protected readonly hoursMinutes = hoursMinutes;

  /** "in 1 uscita", "in 5 uscite". */
  protected outings(count: number): string {
    return `in ${count} ${count === 1 ? 'uscita' : 'uscite'}`;
  }

  /** "in 1 giorno su 7", "in 5 giorni su 7". */
  protected activeDays(t: TrainingSummary): string {
    return `in ${t.activeDays} ${t.activeDays === 1 ? 'giorno' : 'giorni'} su ${t.days}`;
  }

  protected barHeight(bar: TrainingBar, t: TrainingSummary): number {
    const longest = Math.max(...t.bars.map((b) => b.meters));
    return longest > 0 ? Math.max(4, Math.round((bar.meters / longest) * BAR_MAX_PX)) : 4;
  }

  /** What the bar chart says to a screen reader. */
  protected barsLabel(t: TrainingSummary): string {
    const unit = t.weekly ? 'settimana' : 'giorno';
    return `Distanza per ${unit} negli ultimi ${t.days} giorni: ${formatKm(t.distanceM)} in totale`;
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

  private async loadSports(): Promise<void> {
    try {
      this.sports.set(await this.api.sports());
    } catch {
      // Without the list the filter offers only "Tutti gli sport"
      this.sports.set([]);
    }
  }

  /**
   * All the period's activities, in pages of 200. The API answers strictly
   * before `before`, so each page is asked 1 ms after the last start_time
   * seen: activities sharing that time come back too, and the ids already
   * kept are skipped. A page that adds nothing ends the loop.
   */
  private async loadTraining(period: Period, sport: Sport | null): Promise<void> {
    const request = ++this.trainingRequest;
    const now = new Date();
    const { from, to } = periodRange(period, now);
    const filter = sport ? { from, to, sport } : { from, to };
    this.trainingLoading.set(true);
    try {
      const activities: GarminActivity[] = [];
      const seen = new Set<number>();
      let before: string | undefined;
      for (;;) {
        const page = await this.api.activities(PAGE, before, filter);
        if (request !== this.trainingRequest) {
          return;
        }
        const fresh = page.filter((a) => !seen.has(a.id));
        for (const a of fresh) {
          seen.add(a.id);
          activities.push(a);
        }
        if (page.length < PAGE || fresh.length === 0) {
          break;
        }
        const last = page[page.length - 1].start_time;
        before = new Date(Date.parse(last) + 1).toISOString();
      }
      this.trainingData.set({ from, to, today: localDate(now), activities });
      this.trainingFailed.set(false);
    } catch {
      if (request === this.trainingRequest) {
        this.trainingFailed.set(true);
      }
    } finally {
      if (request === this.trainingRequest) {
        this.trainingLoading.set(false);
      }
    }
  }

  private async loadLatest(sport: Sport | null): Promise<void> {
    const request = ++this.latestRequest;
    try {
      const latest = await this.api.activities(5, undefined, sport ? { sport } : {});
      if (request === this.latestRequest) {
        this.latest.set(latest);
        this.latestFailed.set(false);
      }
    } catch {
      if (request === this.latestRequest) {
        this.latestFailed.set(true);
      }
    }
  }

  /** The training block's figures; null until the first answer. */
  protected readonly training = computed(() => {
    const data = this.trainingData();
    return data ? summarizeTraining(data.activities, data.from, data.to, data.today) : null;
  });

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
    const badge = status ? HRV_BADGES[status] : null;
    return badge ? { label: badge.label, classes: BAND_BADGE[badge.tone] } : null;
  });

  /** "fascia normale 52–68 ms" over the HRV chart, when the range is known. */
  protected readonly hrvRange = computed(() => {
    const hrv = this.summary()?.hrv;
    if (hrv?.low === null || hrv?.low === undefined || hrv.high === null) {
      return null;
    }
    const [low, high] = [Math.min(hrv.low, hrv.high), Math.max(hrv.low, hrv.high)];
    return `fascia normale ${low}–${high} ms`;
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

  /** Lower resting HR than usual reads as good (ok tone); higher stays neutral. */
  protected readonly restingDelta = computed(() => {
    const delta = this.summary()?.restingHr.delta;
    if (delta === null || delta === undefined) {
      return null;
    }
    if (delta < 0) {
      return { text: `↓ ${-delta}`, classes: BAND_BADGE.ok };
    }
    return { text: delta > 0 ? `↑ ${delta}` : '= 0', classes: BAND_BADGE.neutral };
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
  protected readonly neutralBadge = BAND_BADGE.neutral;
  protected readonly duration = formatDuration;
  protected readonly distance = formatDistance;

  /** "oggi", "ieri" or a short date, for the day a value comes from. */
  protected dayOf(value: Dated | null): string {
    const data = this.daily();
    return value && data ? dayLabel(value.date, data.today) : '';
  }

  /** The page of a measure, on the day its value comes from. */
  protected dayPage(metric: RecoveryMetric, value: Dated | null): string[] {
    return ['/recovery', metric, value?.date ?? localDate(new Date())];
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
