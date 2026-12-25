import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';

import type { MapPlace } from '../activities/track-map';
import { stationsOf } from './conditions.format';
import { RouteConditions, RoutesService } from './routes.service';

/** What the weather is asked of. */
interface Subject {
  readonly of: 'route' | 'activity';
  readonly id: number;
}

/** The stations measure every hour: asking more often than this gives nothing new. */
const FRESH_MS = 15 * 60_000;
const CHECK_EVERY_MS = 60_000;

/**
 * The weather measured near one route or activity, for the map and the section of its page,
 * which provides it. On a page left open it asks again, so that yesterday's weather is never read
 * as today's.
 */
@Injectable()
export class ConditionsStore {
  private readonly api = inject(RoutesService);
  private readonly document = inject(DOCUMENT);

  readonly state = signal<'loading' | 'failed' | 'none' | 'ready'>('loading');
  readonly answer = signal<RouteConditions | null>(null);
  /** Moves on a page left open: "alle 22:00" becomes "ieri alle 22:00". */
  readonly now = signal(new Date());
  readonly canRead = computed(() => this.answer()?.can_read_stations ?? false);
  /** The stations whose values the page shows, numbered as on the map. */
  readonly stations = computed(() => stationsOf(this.answer()?.points ?? [], this.now()));

  /** The same stations as the map shows them; the one that does not say where it is, is not there. */
  readonly places = computed<MapPlace[]>(() =>
    this.stations().flatMap(({ id, number, name, at }) =>
      at ? [{ id, number, label: `Stazione meteo ${number}: ${name}`, at }] : [],
    ),
  );

  /** Where the station being read was asked for, and what came of the last one. */
  readonly reading = signal<string | null>(null);
  readonly outcome = signal<{ at: string; text: string } | null>(null);

  private subject: Subject | null = null;
  private askedAt = 0;
  /** Answers to an older request are dropped, and so are those for what was left behind. */
  private request = 0;

  constructor() {
    const refresh = () => this.refresh();
    const timer = setInterval(refresh, CHECK_EVERY_MS);
    // At once when the person comes back: the timers of a hidden page are slow
    this.document.addEventListener('visibilitychange', refresh);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.document.removeEventListener('visibilitychange', refresh);
    });
  }

  /** Starts from nothing for a route, or an activity. */
  show(id: number, of: Subject['of'] = 'route'): void {
    this.start({ of, id });
  }

  /** Nothing to ask the weather of. */
  clear(): void {
    this.start(null);
  }

  private start(subject: Subject | null): void {
    this.subject = subject;
    this.request++;
    this.state.set(subject ? 'loading' : 'none');
    this.answer.set(null);
    this.reading.set(null);
    this.outcome.set(null);
    if (subject) {
      void this.load(subject);
    }
  }

  /** Has a station read now, then loads what it measured. One at a time, as the service does. */
  async read(at: string, station: number): Promise<void> {
    const subject = this.subject;
    if (this.reading() !== null || subject === null) {
      return;
    }
    this.reading.set(at);
    this.outcome.set(null);
    let text: string;
    try {
      text = (await this.api.readStation(station)).read ? 'Aggiornata' : 'Già aggiornata';
      if (subject === this.subject) {
        // Also when it was not read now: that can have been after this page was opened
        await this.load(subject);
      }
    } catch (error) {
      text =
        error instanceof HttpErrorResponse && error.status === 429
          ? "Troppi aggiornamenti nell'ultima ora: riprova più tardi"
          : 'Non aggiornata: riprova più tardi';
    }
    if (subject === this.subject) {
      this.reading.set(null);
      this.outcome.set({ at, text });
    }
  }

  private refresh(): void {
    if (this.document.hidden || this.state() === 'none' || this.subject === null) {
      return;
    }
    this.now.set(new Date());
    if (Date.now() - this.askedAt >= FRESH_MS) {
      void this.load(this.subject);
    }
  }

  private async load({ of, id }: Subject): Promise<void> {
    const request = ++this.request;
    this.askedAt = Date.now();
    try {
      const conditions = await (of === 'route'
        ? this.api.conditions(id)
        : this.api.activityConditions(id));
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
