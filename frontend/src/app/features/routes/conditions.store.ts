import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';

import { stationsOf, stationsOnMap } from './conditions.format';
import { LinePlace, RouteConditions, RoutesService, WeatherStations } from './routes.service';

/** What the weather is asked of. */
type Subject =
  | { readonly of: 'route'; readonly id: number }
  /** One that is not a saved route. */
  | { readonly of: 'line'; readonly places: readonly LinePlace[] };

/** The stations measure every hour: asking more often than this gives nothing new. */
const FRESH_MS = 15 * 60_000;
const CHECK_EVERY_MS = 60_000;

/**
 * The weather measured near one route or another line, for the map and the section of its page,
 * which provides it; and that of every station, for a map that shows them. On a page left open it asks again, so that yesterday's weather is never read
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
  /** Whose data they are, and what can be done with them: the same for both answers. */
  readonly about = computed(() => this.answer() ?? this.everywhere());
  // The service says it of a line only
  readonly canRead = computed(
    () =>
      (this.answer()?.can_read_stations ?? false) ||
      (this.everywhere()?.can_read_stations ?? false),
  );
  /** The stations whose values the page shows. */
  readonly stations = computed(() => stationsOf(this.answer()?.points ?? [], this.now()));

  /** Every station, while a map shows them. */
  readonly mapState = signal<'off' | 'loading' | 'failed' | 'none' | 'ready'>('off');
  private readonly everywhere = signal<WeatherStations | null>(null);
  /** The stations for a map: those above, then all the others. */
  readonly onMap = computed(() =>
    this.mapState() === 'off'
      ? []
      : stationsOnMap(this.stations(), this.everywhere()?.stations ?? [], this.now()),
  );

  /** Where the station being read was asked for, and what came of the last one. */
  readonly reading = signal<string | null>(null);
  readonly outcome = signal<{ at: string; text: string } | null>(null);

  private subject: Subject | null = null;
  private askedAt = 0;
  /** Answers to an older request are dropped, and so are those for what was left behind. */
  private request = 0;
  private mapAskedAt = 0;
  private mapRequest = 0;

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

  /** Starts from nothing for a route. */
  show(id: number): void {
    this.start({ of: 'route', id });
  }

  /** For a line that can change: until the next answer, what is there stays. */
  near(places: readonly LinePlace[]): void {
    const subject: Subject = { of: 'line', places };
    if (this.subject?.of === 'line' && this.answer()) {
      this.subject = subject;
      void this.load(subject);
    } else {
      this.start(subject);
    }
  }

  /** Asks again for what did not come. */
  retry(): void {
    if (this.subject && this.state() === 'failed') {
      this.state.set('loading');
      void this.load(this.subject);
    }
    if (this.mapState() === 'failed') {
      this.mapState.set('loading');
      void this.loadMap();
    }
  }

  /** Whether a map shows the stations: only then all of them are asked for. */
  showOnMap(on: boolean): void {
    if (on === (this.mapState() !== 'off')) {
      return;
    }
    this.mapRequest++;
    this.everywhere.set(null);
    this.mapState.set(on ? 'loading' : 'off');
    if (on) {
      void this.loadMap();
    }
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
    if (this.reading() !== null) {
      return;
    }
    this.reading.set(at);
    this.outcome.set(null);
    let text: string;
    try {
      text = (await this.api.readStation(station)).read ? 'Aggiornata' : 'Già aggiornata';
      if (subject === this.subject) {
        // Also when it was not read now: that can have been after this page was opened
        await Promise.all([
          subject && this.load(subject),
          this.mapState() !== 'off' && this.loadMap(),
        ]);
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
    if (this.document.hidden) {
      return;
    }
    const line = this.state() !== 'none' ? this.subject : null;
    const map = this.mapState() !== 'off' && this.mapState() !== 'none';
    if (line || map) {
      this.now.set(new Date());
    }
    if (line && Date.now() - this.askedAt >= FRESH_MS) {
      void this.load(line);
    }
    if (map && Date.now() - this.mapAskedAt >= FRESH_MS) {
      void this.loadMap();
    }
  }

  private async loadMap(): Promise<void> {
    const request = ++this.mapRequest;
    this.mapAskedAt = Date.now();
    let next: WeatherStations | null = null;
    let state: 'ready' | 'none' | 'failed';
    try {
      next = await this.api.stations();
      state = next ? 'ready' : 'none';
    } catch {
      state = 'failed';
    }
    if (request === this.mapRequest) {
      this.now.set(new Date());
      this.everywhere.set(next);
      this.mapState.set(state);
    }
  }

  private async load(subject: Subject): Promise<void> {
    const request = ++this.request;
    this.askedAt = Date.now();
    try {
      const conditions = await (subject.of === 'route'
        ? this.api.conditions(subject.id)
        : this.api.lineConditions(subject.places));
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
