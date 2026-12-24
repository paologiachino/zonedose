import { Component, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { PageHeader } from '../../shared/page-header';
import { Card } from '../../shared/ui/card';
import { ALERT, badge, button } from '../../shared/ui/ui-classes';
import { formatDistance, formatNumber } from '../activities/format';
import { RouteImport } from './route-import';
import { describeRouteError, ROUTE_SPORT_LABELS } from './routes.format';
import { PlannedRoute, RoutesService } from './routes.service';

/** The planned routes, and the import of a new one. */
@Component({
  selector: 'app-routes',
  imports: [Card, PageHeader, RouteImport, RouterLink],
  templateUrl: './routes.html',
})
export class RoutesPage {
  private readonly api = inject(RoutesService);
  private readonly router = inject(Router);

  protected readonly routes = signal<PlannedRoute[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Opened from the button; without routes the form is always there. */
  protected readonly importing = signal(false);
  protected readonly importer = viewChild(RouteImport);

  protected readonly sportLabels = ROUTE_SPORT_LABELS;
  protected readonly ui = { alert: ALERT, badge: badge(), primary: button('primary') };
  protected readonly distance = formatDistance;
  protected readonly number = formatNumber;

  constructor() {
    void this.load();
  }

  protected open(route: PlannedRoute): void {
    void this.router.navigate(['/routes', route.id]);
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
