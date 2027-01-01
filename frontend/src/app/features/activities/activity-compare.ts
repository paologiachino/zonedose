import { DatePipe, formatDate } from '@angular/common';
import { Component, computed, effect, inject, input, LOCALE_ID, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { PageHeader } from '../../shared/page-header';
import { describeGarminError, GarminService } from '../garmin/garmin.service';
import {
  compareContext,
  CompareSide,
  curveRows,
  overlayCharts,
  rangeRows,
  summaryRows,
  Tone,
  zoneRows,
} from './compare';
import { formatDuration, formatNumber, formatSpan, SPORT_LABELS } from './format';
import { CHART_FRAME, LineChart } from './line-chart';
import { ALERT, button, LINK } from '../../shared/ui/ui-classes';

/** Text colour of a delta: ok better, danger worse, muted otherwise. */
export const TONES: Record<Tone, string> = {
  better: 'text-ok',
  worse: 'text-danger',
  neutral: 'text-muted',
};

/**
 * Two activities side by side: `a` (the newer, as the links open it) and `b`,
 * with every delta a − b. The figures are computed here from the detail and
 * track endpoints (compare.ts); nothing new is asked of the backend.
 */
@Component({
  selector: 'app-activity-compare',
  imports: [DatePipe, LineChart, PageHeader, RouterLink],
  templateUrl: './activity-compare.html',
})
export class ActivityCompare {
  private readonly api = inject(GarminService);
  private readonly locale = inject(LOCALE_ID);

  /** `?a=` and `?b=` in the address, bound by the router. */
  readonly a = input<string>();
  readonly b = input<string>();

  protected readonly sides = signal<[CompareSide, CompareSide] | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Both ids the same: nothing to compare. */
  protected readonly sameActivity = signal(false);

  protected readonly tones = TONES;
  protected readonly frame = CHART_FRAME;
  protected readonly ui = { alert: ALERT, link: LINK, secondary: button('secondary') };
  protected readonly sportLabels = SPORT_LABELS;
  protected readonly duration = formatDuration;
  protected readonly span = formatSpan;
  protected readonly watts = (v: number | null) => formatNumber(v, 'W');

  protected readonly context = computed(() => {
    const s = this.sides();
    return s ? compareContext(s[0], s[1]) : null;
  });
  protected readonly summary = computed(() => this.rows(summaryRows));
  protected readonly ranges = computed(() => this.rows(rangeRows));
  protected readonly curve = computed(() => this.rows(curveRows));
  protected readonly zones = computed(() => {
    const s = this.sides();
    if (!s) {
      return [];
    }
    const [a, b] = s.map((x) => x.detail);
    return [
      { title: 'Frequenza cardiaca', rows: zoneRows(a.hr_zones_s, b.hr_zones_s) },
      { title: 'Potenza', rows: zoneRows(a.power_zones_s, b.power_zones_s) },
    ].filter((g) => g.rows !== null);
  });
  protected readonly charts = computed(() => {
    const s = this.sides();
    return s ? overlayCharts(s[0], s[1]) : [];
  });
  /** Each side's name and date, for the table heads and the chart legends. */
  protected readonly labels = computed(() =>
    (this.sides() ?? []).map(
      (s) =>
        `${s.detail.activity.name ?? 'Attività'} (${formatDate(s.detail.activity.start_time, 'd MMM y', this.locale)})`,
    ),
  );

  constructor() {
    effect(() => void this.load(Number(this.a()), Number(this.b())));
  }

  /** Signed seconds: "+1:30", "−0:45". */
  protected signedDuration(seconds: number): string {
    const sign = seconds > 0 ? '+' : seconds < 0 ? '−' : '';
    return `${sign}${formatDuration(Math.abs(seconds))}`;
  }

  protected signedWatts(watts: number | null): string {
    if (watts === null) {
      return '—';
    }
    const sign = watts > 0 ? '+' : watts < 0 ? '−' : '';
    return `${sign}${formatNumber(Math.abs(watts), 'W')}`;
  }

  /** Zone bars as a share of the longer of the two times. */
  protected share(seconds: number, rows: { a: number; b: number }[]): number {
    const longest = Math.max(...rows.flatMap((r) => [r.a, r.b]), 1);
    return (seconds / longest) * 100;
  }

  private rows<T>(build: (a: CompareSide, b: CompareSide) => T[]): T[] {
    const s = this.sides();
    return s ? build(s[0], s[1]) : [];
  }

  /** Answers for an address already left are dropped, errors and loading included. */
  private request = 0;

  private async load(a: number, b: number): Promise<void> {
    const id = ++this.request;
    const isLatest = () => id === this.request;
    this.loading.set(true);
    this.error.set(null);
    this.sides.set(null);
    this.sameActivity.set(false);
    try {
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) {
        return;
      }
      if (a === b) {
        this.sameActivity.set(true);
        return;
      }
      const [da, db, ta, tb] = await Promise.all([
        this.api.activity(a),
        this.api.activity(b),
        this.api.track(a),
        this.api.track(b),
      ]);
      if (isLatest() && da && db) {
        this.sides.set([
          { detail: da, track: ta },
          { detail: db, track: tb },
        ]);
      }
    } catch (error) {
      if (isLatest()) {
        this.error.set(describeGarminError(error, 'load'));
      }
    } finally {
      if (isLatest()) {
        this.loading.set(false);
      }
    }
  }
}
