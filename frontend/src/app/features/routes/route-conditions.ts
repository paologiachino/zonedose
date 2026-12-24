import { Component, computed, effect, inject, input, signal } from '@angular/core';

import { button, LINK } from '../../shared/ui/ui-classes';
import { byStation, placeTitle } from './conditions.format';
import { RouteConditions, RoutesService } from './routes.service';

/**
 * The weather measured near a route, by place. It loads on its own, so the page never
 * waits for it, and draws nothing where there is no weather service.
 */
@Component({
  selector: 'app-route-conditions',
  host: { class: 'block empty:hidden' },
  templateUrl: './route-conditions.html',
})
export class RouteConditionsView {
  private readonly api = inject(RoutesService);

  readonly routeId = input.required<number>();

  protected readonly state = signal<'loading' | 'failed' | 'none' | 'ready'>('loading');
  private readonly answer = signal<{ conditions: RouteConditions; at: Date } | null>(null);
  /** The places opened, by position. */
  private readonly open = signal<ReadonlySet<number>>(new Set());

  protected readonly source = computed(() => this.answer()?.conditions.source);
  protected readonly places = computed(() => {
    const answer = this.answer();
    return (answer?.conditions.points ?? []).map((place, index) => {
      const stations = byStation(place, answer!.at);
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

  /** Answers to an older request are dropped. */
  private request = 0;

  constructor() {
    effect(() => void this.load(this.routeId()));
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

  private async load(id: number): Promise<void> {
    const request = ++this.request;
    this.state.set('loading');
    this.answer.set(null);
    this.open.set(new Set());
    try {
      const conditions = await this.api.conditions(id);
      if (request === this.request) {
        this.answer.set(conditions && { conditions, at: new Date() });
        this.state.set(conditions ? 'ready' : 'none');
      }
    } catch {
      if (request === this.request) {
        this.state.set('failed');
      }
    }
  }
}
