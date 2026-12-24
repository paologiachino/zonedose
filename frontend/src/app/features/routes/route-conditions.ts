import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';

import { button, LINK } from '../../shared/ui/ui-classes';
import { byStation, placeTitle } from './conditions.format';
import { RouteConditions, RoutesService } from './routes.service';

/** The stations measure every hour: asking more often than this gives nothing new. */
const FRESH_MS = 15 * 60_000;
const CHECK_EVERY_MS = 60_000;

/**
 * The weather measured near a route, by place. It loads on its own, so the page never
 * waits for it, and draws nothing where there is no weather service. On a page left open it
 * asks again, so that yesterday's weather is never read as today's.
 */
@Component({
  selector: 'app-route-conditions',
  host: { class: 'block empty:hidden' },
  templateUrl: './route-conditions.html',
})
export class RouteConditionsView {
  private readonly api = inject(RoutesService);
  private readonly document = inject(DOCUMENT);

  readonly routeId = input.required<number>();

  protected readonly state = signal<'loading' | 'failed' | 'none' | 'ready'>('loading');
  private readonly answer = signal<RouteConditions | null>(null);
  /** Moves on a page left open: "alle 22:00" becomes "ieri alle 22:00". */
  private readonly now = signal(new Date());
  private askedAt = 0;
  /** The places opened, by position. */
  private readonly open = signal<ReadonlySet<number>>(new Set());

  /** Where the station being read was asked for, and what came of the last one. */
  protected readonly reading = signal<string | null>(null);
  protected readonly outcome = signal<{ at: string; text: string } | null>(null);

  protected readonly canRead = computed(() => this.answer()?.can_read_stations ?? false);
  protected readonly source = computed(() => this.answer()?.source);
  protected readonly places = computed(() => {
    const now = this.now();
    return (this.answer()?.points ?? []).map((place, index) => {
      const stations = byStation(place, now);
      const open = this.open().has(index);
      return {
        title: placeTitle(place),
        open,
        hasMore: stations.some((s) => s.more.length > 0),
        noData: stations.length === 0,
        // Closed, a station with only the rest to say is not named
        stations: stations.filter((s) => open || s.current.length > 0 || s.day.length > 0),
      };
    });
  });

  protected readonly ui = { link: LINK, secondary: button('secondary') };

  /** Answers to an older request are dropped, and so are those for a route left behind. */
  private request = 0;
  private readingFor = 0;

  constructor() {
    effect(() => {
      const id = this.routeId();
      this.state.set('loading');
      this.answer.set(null);
      this.open.set(new Set());
      this.readingFor = id;
      this.reading.set(null);
      this.outcome.set(null);
      void this.load(id);
    });
    const refresh = () => this.refresh();
    const timer = setInterval(refresh, CHECK_EVERY_MS);
    // At once when the person comes back: the timers of a hidden page are slow
    this.document.addEventListener('visibilitychange', refresh);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.document.removeEventListener('visibilitychange', refresh);
    });
  }

  private refresh(): void {
    if (this.document.hidden || this.state() === 'none') {
      return;
    }
    this.now.set(new Date());
    if (Date.now() - this.askedAt >= FRESH_MS) {
      void this.load(this.routeId());
    }
  }

  protected toggle(index: number): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (!next.delete(index)) {
        next.add(index);
      }
      return next;
    });
  }

  /** Has a station read now, then shows what it measured. One at a time, as the service does. */
  protected async read(at: string, station: number): Promise<void> {
    if (this.reading() !== null) {
      return;
    }
    const route = this.routeId();
    this.reading.set(at);
    this.outcome.set(null);
    let text: string;
    try {
      text = (await this.api.readStation(station)).read ? 'Aggiornata' : 'Già aggiornata';
      if (route === this.readingFor) {
        // Also when it was not read now: that can have been after this page was opened
        await this.load(route);
      }
    } catch (error) {
      text =
        error instanceof HttpErrorResponse && error.status === 429
          ? "Troppi aggiornamenti nell'ultima ora: riprova più tardi"
          : 'Non aggiornata: riprova più tardi';
    }
    if (route === this.readingFor) {
      this.reading.set(null);
      this.outcome.set({ at, text });
    }
  }

  private async load(id: number): Promise<void> {
    const request = ++this.request;
    this.askedAt = Date.now();
    try {
      const conditions = await this.api.conditions(id);
      if (request === this.request) {
        this.now.set(new Date());
        this.answer.set(conditions);
        this.state.set(conditions ? 'ready' : 'none');
      }
    } catch {
      if (request === this.request) {
        this.answer.set(null);
        this.state.set('failed');
      }
    }
  }
}
