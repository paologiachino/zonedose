import { Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { SportIcon } from '../../shared/ui/sport-icon';
import { PageHeader } from '../../shared/page-header';
import { SEARCH_DELAY_MS } from '../../shared/search';
import { Card } from '../../shared/ui/card';
import { ChipGroup } from '../../shared/ui/chip-group';
import { ALERT, badge, button, FIELD_LABEL, INPUT, LINK } from '../../shared/ui/ui-classes';
import { formatDistance, formatNumber } from '../activities/format';
import { RouteImport } from './route-import';
import { filterRoutes, readQuery, RoutesQuery, sportOptions, typeOptions } from './routes.filter';
import { describeRouteError, routeKind } from './routes.format';
import { PlannedRoute, RoutesService } from './routes.service';

/** The planned routes, narrowed by name, sport and type, and the import of a new one. */
@Component({
  selector: 'app-routes',
  imports: [Card, ChipGroup, PageHeader, RouteImport, RouterLink, SportIcon],
  templateUrl: './routes.html',
})
export class RoutesPage {
  private readonly api = inject(RoutesService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly routes = signal<PlannedRoute[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected readonly query = computed(() => readQuery(this.params()));
  protected readonly shown = computed(() => filterRoutes(this.routes(), this.query()));
  protected readonly sports = computed(() => sportOptions(this.routes()));
  protected readonly types = computed(() => typeOptions(this.routes(), this.query().sport));
  protected readonly filtered = computed(() => {
    const { q, sport, type } = this.query();
    return !!(q || sport || type);
  });
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  /** Not every installation has the routing engine. */
  protected readonly canDraw = signal(false);

  /** Opened from the button; without routes the form is always there. */
  protected readonly importing = signal(false);
  protected readonly importer = viewChild(RouteImport);

  protected readonly kind = routeKind;
  protected readonly ui = {
    alert: ALERT,
    badge: badge(),
    fieldLabel: FIELD_LABEL,
    input: INPUT,
    link: LINK,
    primary: button('primary'),
    secondary: button('secondary'),
  };
  protected readonly distance = formatDistance;
  protected readonly number = formatNumber;

  constructor() {
    void this.load();
    void this.askPlanner();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  protected search(text: string): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.change({ q: text }), SEARCH_DELAY_MS);
  }

  protected change(update: Partial<RoutesQuery>): void {
    const next = { ...this.query(), ...update };
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v || null])),
      replaceUrl: true,
    });
  }

  protected clear(): void {
    clearTimeout(this.searchTimer);
    this.change({ q: '', sport: '', type: '' });
  }

  protected open(route: PlannedRoute): void {
    void this.router.navigate(['/routes', route.id]);
  }

  /** Without an answer there is no button, and nothing else changes. */
  private async askPlanner(): Promise<void> {
    try {
      this.canDraw.set(await this.api.planner());
    } catch (error) {
      console.error('The planner did not answer', error);
    }
  }

  private async load(): Promise<void> {
    try {
      this.routes.set(await this.api.list());
    } catch (error) {
      this.error.set(describeRouteError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }
}
