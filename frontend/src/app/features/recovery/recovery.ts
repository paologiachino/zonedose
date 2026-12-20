import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Card } from '../../shared/ui/card';
import { FigureTile } from '../../shared/ui/figure-tile';
import { PageBand } from '../../shared/ui/page-band';
import { ALERT, button, LINK, segment } from '../../shared/ui/ui-classes';
import {
  describeGarminError,
  GarminCurve,
  GarminCurveName,
  GarminDaily,
  GarminDayDetail,
  GarminService,
} from '../garmin/garmin.service';
import { addDays, datesBetween, hoursMinutes, localDate, parseLocal } from '../home/daily-summary';
import { DayCurve } from './day-curve';
import { DayTrend } from './day-trend';
import {
  clock,
  eventLabel,
  figures,
  hrvBadge,
  METRICS,
  signed,
  sleepComponents,
  splitFigures,
} from './metrics';

/** Days in the chart at the bottom. */
const TREND_DAYS = 30;

/** Phases of the sleep, deepest first, in the colours of the dashboard. */
const PHASES = [
  { key: 'deep_sleep_s', label: 'Profondo', classes: 'bg-coral' },
  { key: 'light_sleep_s', label: 'Leggero', classes: 'bg-coral-soft' },
  { key: 'rem_sleep_s', label: 'REM', classes: 'bg-sleep-rem' },
  { key: 'awake_s', label: 'Sveglio', classes: 'bg-sleep-awake' },
] as const;

/** What a request gave: nothing yet, its answer, or why there is none. */
type Answer<T> =
  { state: 'loading' } | { state: 'ready'; value: T } | { state: 'failed'; error: unknown };

const LOADING = { state: 'loading' } as const;

function format(date: string, options: Intl.DateTimeFormatOptions): string {
  return parseLocal(date).toLocaleDateString('it-IT', options);
}

/** "Sabato 5 dicembre 2026", or the two days a night goes across. */
function dayTitle(date: string, night: boolean): string {
  const full = format(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (!night) {
    return full[0].toUpperCase() + full.slice(1);
  }
  const evening = addDays(date, -1);
  const sameMonth = evening.slice(0, 7) === date.slice(0, 7);
  const before = format(evening, {
    weekday: 'long',
    day: 'numeric',
    ...(sameMonth ? {} : { month: 'long' }),
  });
  return `Notte tra ${before} e ${full}`;
}

/**
 * One day of a recovery measure (HRV, sleep, Body Battery, resting heart
 * rate): its figures, its readings along the day and the 30 days around it.
 * Measure and day are in the address, so a page can be kept or gone back to.
 */
@Component({
  selector: 'app-recovery',
  imports: [Card, DayCurve, DayTrend, FigureTile, PageBand, RouterLink],
  templateUrl: './recovery.html',
})
export class Recovery {
  private readonly api = inject(GarminService);
  private readonly router = inject(Router);

  /** `:metric` and `:date` in the address, bound by the router. */
  readonly metric = input.required<string>();
  readonly date = input.required<string>();

  protected readonly metrics = METRICS;
  protected readonly clock = clock;
  protected readonly signed = signed;
  protected readonly eventLabel = eventLabel;
  protected readonly duration = hoursMinutes;
  protected readonly ui = { alert: ALERT, link: LINK, onNavy: button('on-navy'), segment };

  protected readonly today = localDate(new Date());

  protected readonly info = computed(() => METRICS.find((m) => m.metric === this.metric()) ?? null);

  /** The day of the address; null when it is not one, or has not come yet. */
  protected readonly day = computed(() => {
    const date = this.date();
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date && date <= this.today
      ? date
      : null;
  });

  protected readonly previous = computed(() => addDays(this.date(), -1));
  protected readonly next = computed(() =>
    this.date() < this.today ? addDays(this.date(), 1) : null,
  );

  protected readonly subtitle = computed(() => dayTitle(this.date(), this.info()?.night ?? false));

  protected readonly detail = signal<Answer<GarminDayDetail>>(LOADING);
  protected readonly curve = signal<Answer<GarminCurve>>(LOADING);
  protected readonly days = signal<Answer<GarminDaily[]>>(LOADING);

  /**
   * Last day of the chart: today, or the open day when it is further back
   * than the chart reaches. It stays while the open day is in the chart, so
   * a click on a day does not move the others.
   */
  private readonly trendEnd = linkedSignal<string | null, string | null>({
    source: () => (this.info() ? this.day() : null),
    computation: (day, previous) => {
      if (!day) {
        return null;
      }
      return (
        [previous?.value, this.today].find(
          (end) => end && day <= end && day > addDays(end, -TREND_DAYS),
        ) ?? day
      );
    },
  });

  constructor() {
    this.load(
      () => (this.info() ? this.day() : null),
      this.detail,
      (day) => this.api.day(day),
    );
    const curveOf = computed<{ day: string; name: GarminCurveName } | null>(
      () => {
        const [day, name] = [this.day(), this.info()?.curve];
        return day && name ? { day, name } : null;
      },
      { equal: (a, b) => a?.day === b?.day && a?.name === b?.name },
    );
    this.load(curveOf, this.curve, ({ day, name }) => this.api.curve(day, name));
    // Six days more than the chart shows, for the 7-day average of its first
    this.load(this.trendEnd, this.days, (end) =>
      this.api.daily(addDays(end, -(TREND_DAYS + 5)), end),
    );
  }

  /** Asks again whenever what to ask changes; the answer to an earlier question is dropped. */
  private load<Q, A>(
    question: () => Q | null,
    answer: { set(value: Answer<A>): void },
    ask: (question: Q) => Promise<A>,
  ): void {
    effect((onCleanup) => {
      const q = question();
      let current = true;
      onCleanup(() => (current = false));
      untracked(() => {
        answer.set(LOADING);
        if (q === null) {
          return;
        }
        ask(q).then(
          (value) => current && answer.set({ state: 'ready', value }),
          (error: unknown) => current && answer.set({ state: 'failed', error }),
        );
      });
    });
  }

  protected readonly figures = computed(() => {
    const detail = this.detail();
    const info = this.info();
    if (detail.state !== 'ready' || !info) {
      return [];
    }
    const days = this.days();
    const from = addDays(this.date(), -6);
    const week =
      days.state === 'ready'
        ? days.value.filter((d) => d.date >= from && d.date <= this.date())
        : [];
    return figures(info.metric, detail.value, week);
  });

  /** The band's tiles and chips. */
  protected readonly band = computed(() => splitFigures(this.figures()));

  /** The HRV status as a badge on the band; null on the other measures. */
  protected readonly badge = computed(() => {
    const detail = this.detail();
    return detail.state === 'ready' && this.info()?.metric === 'hrv'
      ? hrvBadge(detail.value)
      : null;
  });

  /** The phases present, as shares of the night; empty when none. */
  protected readonly phases = computed(() => {
    const detail = this.detail();
    if (detail.state !== 'ready') {
      return [];
    }
    const present = PHASES.flatMap((p) => {
      const seconds = detail.value[p.key];
      return seconds ? [{ ...p, seconds }] : [];
    });
    const total = present.reduce((sum, p) => sum + p.seconds, 0);
    return present.map((p) => ({ ...p, percent: (p.seconds / total) * 100 }));
  });

  protected readonly components = computed(() => {
    const detail = this.detail();
    return detail.state === 'ready' ? sleepComponents(detail.value) : [];
  });

  protected readonly reference = computed(() => {
    const detail = this.detail();
    const day = detail.state === 'ready' ? detail.value : null;
    return {
      low: day?.hrv_balanced_low ?? null,
      high: day?.hrv_balanced_high ?? null,
      resting: day?.resting_hr ?? null,
    };
  });

  /** What charged or drained the Body Battery; an effect of zero says nothing. */
  protected readonly events = computed(() => {
    const curve = this.curve();
    return curve.state === 'ready' ? curve.value.events.filter((e) => e.impact) : [];
  });

  protected readonly hasReadings = computed(() => {
    const curve = this.curve();
    return curve.state === 'ready' && curve.value.values.some((v) => v !== null);
  });

  /** Why there are no readings, and whether the Garmin page can help. */
  protected readonly curveError = computed(() => {
    const curve = this.curve();
    if (curve.state !== 'failed') {
      return null;
    }
    const status = curve.error instanceof HttpErrorResponse ? curve.error.status : null;
    if (status === 404) {
      return { text: 'Collega Garmin per scaricare le letture del giorno.', key: true };
    }
    if (status === 409) {
      return {
        text: 'Garmin ha rifiutato la chiave salvata: probabilmente è scaduta o è stata revocata.',
        key: true,
      };
    }
    return { text: describeGarminError(curve.error, 'load'), key: false };
  });

  protected readonly trend = computed(() => {
    const days = this.days();
    const end = this.trendEnd();
    const info = this.info();
    if (days.state !== 'ready' || !end || !info) {
      return null;
    }
    const byDate = new Map(days.value.map((d) => [d.date, d[info.trend]]));
    const dates = datesBetween(addDays(end, -(TREND_DAYS - 1)), end);
    return { dates, values: dates.map((d) => byDate.get(d) ?? null) };
  });

  protected readonly trendTitle = computed(() => {
    const end = this.trendEnd();
    return !end || end === this.today
      ? `Ultimi ${TREND_DAYS} giorni`
      : `${TREND_DAYS} giorni fino al ${format(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  });

  protected open(date: string): void {
    void this.router.navigate(['/recovery', this.metric(), date]);
  }

  protected choose(field: HTMLInputElement): void {
    if (field.value && field.value <= this.today) {
      this.open(field.value);
    } else {
      // Emptied, or typed beyond today: back to the open day
      field.value = this.date();
    }
  }
}
