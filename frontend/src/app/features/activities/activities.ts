import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';

import { SportIcon } from '../../shared/ui/sport-icon';
import { PageHeader } from '../../shared/page-header';
import { SEARCH_DELAY_MS } from '../../shared/search';
import { Card } from '../../shared/ui/card';
import { ChipGroup, ChipOption, OptionValue } from '../../shared/ui/chip-group';
import { ALERT, badge, button, FIELD_LABEL, INPUT, LINK } from '../../shared/ui/ui-classes';
import {
  ActivityFilter,
  describeGarminError,
  GarminActivity,
  GarminService,
  GarminSport,
  Sport,
} from '../garmin/garmin.service';
import {
  activityTypeLabel,
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  SPORT_LABELS,
  usesPace,
} from './format';
import { compareQuery } from './compare';

/** Activities asked for at a time. */
export const PAGE_SIZE = 30;

/** The periods offered; "custom" shows two dates. */
export const PERIODS = [
  { key: '', label: 'Sempre' },
  { key: '7d', label: 'Ultimi 7 giorni' },
  { key: '30d', label: 'Ultimi 30 giorni' },
  { key: '90d', label: 'Ultimi 3 mesi' },
  { key: '365d', label: 'Ultimi 12 mesi' },
  { key: 'year', label: "Quest'anno" },
  { key: 'custom', label: 'Date a scelta' },
] as const;

export type Period = (typeof PERIODS)[number]['key'];

/** The filters as the address keeps them, so they survive opening an activity and coming back. */
export interface ListQuery {
  q: string;
  sport: Sport | '';
  type: string;
  period: Period;
  from: string;
  to: string;
}

/** YYYY-MM-DD of a local date. */
function isoDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

/** The filter the backend gets: a period becomes dates counted back from today. */
export function toFilter(query: ListQuery, today = new Date()): ActivityFilter {
  const filter: ActivityFilter = {};
  if (query.q.trim()) {
    filter.q = query.q.trim();
  }
  if (query.sport) {
    filter.sport = query.sport;
  }
  if (query.type) {
    filter.type = query.type;
  }
  const days = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 }[query.period as string];
  if (days) {
    const from = new Date(today);
    from.setDate(from.getDate() - (days - 1));
    filter.from = isoDate(from);
  } else if (query.period === 'year') {
    filter.from = `${today.getFullYear()}-01-01`;
  } else if (query.period === 'custom') {
    if (query.from) {
      filter.from = query.from;
    }
    if (query.to) {
      filter.to = query.to;
    }
  }
  return filter;
}

function readQuery(params: ParamMap): ListQuery {
  const period = PERIODS.some((p) => p.key === params.get('period'))
    ? (params.get('period') as Period)
    : '';
  const sport = params.get('sport') ?? '';
  return {
    q: params.get('q') ?? '',
    sport: sport in SPORT_LABELS ? (sport as Sport) : '',
    type: params.get('type') ?? '',
    period,
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  };
}

/**
 * The activities synced from Garmin, newest first, a page at a time, grouped
 * by sport and narrowed by name, sport, Garmin type and period.
 */
@Component({
  selector: 'app-activities',
  imports: [Card, ChipGroup, DatePipe, PageHeader, RouterLink, SportIcon],
  templateUrl: './activities.html',
})
export class Activities {
  private readonly api = inject(GarminService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly activities = signal<GarminActivity[]>([]);
  protected readonly sports = signal<GarminSport[]>([]);
  /** False when the user has not consented to share; null until known, or if it cannot be read. */
  protected readonly sharingOn = signal<boolean | null>(null);
  protected readonly query = signal<ListQuery>(readQuery(this.route.snapshot.queryParamMap));
  protected readonly loading = signal(true);
  protected readonly loadingMore = signal(false);
  /** A full page came back: there may be older ones. */
  protected readonly hasMore = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Ticked to be compared: at most two, kept across filters and pages while the page is open. */
  protected readonly picked = signal<GarminActivity[]>([]);
  /** `?compare=<id>`: the activity to compare with, fixed at the top; one tick opens the comparison. */
  protected readonly compareId = signal<number | null>(null);
  protected readonly pinned = signal<GarminActivity | null>(null);
  /** Why the fixed activity is not shown: still loading, not found, or an error's message. */
  protected readonly pinnedProblem = signal<string | null>(null);
  protected readonly pair = computed(() => {
    const [x, y] = this.picked();
    return x && y ? compareQuery(x, y) : null;
  });

  protected readonly periods = PERIODS;
  protected readonly sportLabels = SPORT_LABELS;
  protected readonly ui = {
    alert: ALERT,
    badge: badge(),
    fieldLabel: FIELD_LABEL,
    input: INPUT,
    link: LINK,
    onNavy: button('on-navy'),
    secondary: button('secondary'),
  };
  /** The bar of a comparison being chosen: navy, like the bands. */
  protected readonly compareBar =
    'flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy px-4 py-3 text-sm text-white shadow-band';
  /** The small label above each figure of a row. */
  protected readonly figureLabel = 'text-xs font-semibold text-muted';

  /** Every sport (''), then the user's sports, each with how many activities it has. */
  protected readonly sportOptions = computed((): ChipOption[] => [
    { value: '', label: 'Tutti', count: this.total() },
    ...this.sports().map((s) => ({
      value: s.sport,
      label: SPORT_LABELS[s.sport],
      count: s.count,
      sport: s.sport,
    })),
  ]);

  /** The second row: every type ('') and each Garmin type of the chosen sport. */
  protected readonly typeOptions = computed(
    (): ChipOption[] | null =>
      (this.types() ?? null)?.map((t) => ({
        value: t.type,
        label: t.type ? activityTypeLabel(t.type) : 'Tutti i tipi',
        count: t.count,
        ...(t.type ? { sport: this.query().sport || undefined, type: t.type } : {}),
      })) ?? null,
  );
  protected readonly typeLabel = activityTypeLabel;
  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly pace = formatPace;
  protected readonly speed = formatSpeed;
  protected readonly usesPace = usesPace;

  /** Answers to an older filter are dropped when a newer one was asked for. */
  private request = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void this.loadSports();
    void this.loadSharing();
    const subscription = this.route.queryParamMap.subscribe((params) => {
      this.query.set(readQuery(params));
      this.readCompare(params.get('compare'));
      void this.load();
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      clearTimeout(this.searchTimer);
    });
  }

  /**
   * The buttons of the second row: every type ('') and then each Garmin type of
   * the chosen sport; null when there is no choice to make among them.
   */
  protected readonly types = computed(() => {
    const sport = this.sports().find((s) => s.sport === this.query().sport);
    return sport && sport.types.length > 1
      ? [{ type: '', count: sport.count }, ...sport.types]
      : null;
  });

  protected total(): number {
    return this.sports().reduce((sum, s) => sum + s.count, 0);
  }

  protected filtered(): boolean {
    const q = this.query();
    return !!(q.q || q.sport || q.type || q.period);
  }

  protected search(text: string): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.change({ q: text }), SEARCH_DELAY_MS);
  }

  /** The chip group hands back '' (every sport) or one of the user's sports. */
  protected chooseSportValue(value: OptionValue): void {
    this.chooseSport(value as Sport | '');
  }

  protected chooseSport(sport: Sport | ''): void {
    this.change({ sport, type: '' });
  }

  protected change(update: Partial<ListQuery>): void {
    const next = { ...this.query(), ...update };
    if (next.period !== 'custom') {
      next.from = '';
      next.to = '';
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        ...Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v || null])),
        compare: this.compareId(),
      },
      replaceUrl: true,
    });
  }

  protected clear(): void {
    clearTimeout(this.searchTimer);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { compare: this.compareId() },
      replaceUrl: true,
    });
  }

  protected isPicked(activity: GarminActivity): boolean {
    return this.picked().some((a) => a.id === activity.id);
  }

  /** A tick: in compare mode it opens the comparison; otherwise it picks up to two. */
  protected toggle(activity: GarminActivity): void {
    const pinned = this.pinned();
    if (this.compareId() !== null) {
      if (pinned) {
        void this.router.navigate(['/activities/compare'], {
          queryParams: compareQuery(pinned, activity),
        });
      }
      return;
    }
    this.picked.update((list) =>
      list.some((a) => a.id === activity.id)
        ? list.filter((a) => a.id !== activity.id)
        : list.length < 2
          ? [...list, activity]
          : list,
    );
  }

  protected leaveCompare(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { compare: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private readCompare(value: string | null): void {
    // Only a plain positive number is an id: "", "-3" or "abc" mean no compare mode
    const next = value !== null && /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : null;
    if (next === this.compareId()) {
      return;
    }
    this.compareId.set(next);
    this.pinned.set(null);
    this.pinnedProblem.set(null);
    if (next !== null) {
      void this.loadPinned(next);
    }
  }

  private async loadPinned(id: number): Promise<void> {
    this.pinnedProblem.set('loading');
    try {
      const found = await this.api.activity(id);
      if (this.compareId() === id) {
        this.pinned.set(found?.activity ?? null);
        this.pinnedProblem.set(found ? null : 'missing');
      }
    } catch (error) {
      if (this.compareId() === id) {
        this.pinnedProblem.set(describeGarminError(error, 'load'));
      }
    }
  }

  protected unpick(activity: GarminActivity): void {
    this.picked.update((list) => list.filter((a) => a.id !== activity.id));
  }

  protected async more(): Promise<void> {
    const last = this.activities().at(-1);
    if (!last) {
      return;
    }
    const request = this.request;
    this.loadingMore.set(true);
    this.error.set(null);
    try {
      const page = await this.api.activities(PAGE_SIZE, last.start_time, toFilter(this.query()));
      if (request === this.request) {
        this.activities.update((list) => [...list, ...page]);
        this.hasMore.set(page.length === PAGE_SIZE);
      }
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loadingMore.set(false);
    }
  }

  private async load(): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.error.set(null);
    try {
      const page = await this.api.activities(PAGE_SIZE, undefined, toFilter(this.query()));
      if (request === this.request) {
        this.activities.set(page);
        this.hasMore.set(page.length === PAGE_SIZE);
      }
    } catch (error) {
      if (request === this.request) {
        this.error.set(describeGarminError(error, 'load'));
      }
    } finally {
      if (request === this.request) {
        this.loading.set(false);
      }
    }
  }

  private async loadSharing(): Promise<void> {
    try {
      this.sharingOn.set((await this.api.sharing()).consented_at !== null);
    } catch {
      // Only the note depends on it: without the answer there is no note
    }
  }

  private async loadSports(): Promise<void> {
    try {
      this.sports.set(await this.api.sports());
    } catch {
      // The list works without the sport counts; its own error is shown if Garmin data is unreachable
    }
  }
}
