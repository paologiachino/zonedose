import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Confirm } from '../../core/confirm';
import { PageHeader } from '../../shared/page-header';
import { FigureList } from '../../shared/ui/figure-list';
import {
  ALERT,
  badge,
  button,
  chip,
  FIELD_LABEL,
  INPUT,
  LINK,
  NAME_LINK,
} from '../../shared/ui/ui-classes';
import { ElevationProfileView } from '../activities/elevation-profile';
import { formatDistance, formatDuration, formatNumber } from '../activities/format';
import { MapPlace, TrackMap } from '../activities/track-map';
import type { GarminTrack } from '../garmin/garmin.service';
import { formatGrade } from '../segments/segments.format';
import { ConditionsStore } from './conditions.store';
import { RouteConditionsView } from './route-conditions';
import { describeRouteError, E_BIKE, MAX_ROUTE_NAME, routeKind } from './routes.format';
import { RouteSportFields } from './route-sport';
import { StationPopover } from './station-popover';
import { PlannedRouteDetail, RouteSegment, RoutesService, RouteSport } from './routes.service';

/** One planned route: where it goes, how it climbs, and the person's segments on it. */
@Component({
  selector: 'app-route-detail',
  imports: [
    ElevationProfileView,
    FigureList,
    PageHeader,
    RouteConditionsView,
    RouterLink,
    RouteSportFields,
    StationPopover,
    TrackMap,
  ],
  providers: [ConditionsStore],
  templateUrl: './route-detail.html',
})
export class RouteDetailPage {
  private readonly api = inject(RoutesService);
  private readonly router = inject(Router);
  private readonly confirm = inject(Confirm);
  private readonly weather = inject(ConditionsStore);

  /** `:id` in the address, bound by the router. */
  readonly id = input.required<string>();

  protected readonly route = signal<PlannedRouteDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  /** A change or a deletion that failed. */
  protected readonly actionError = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** What is being changed; null while the form is closed. */
  protected readonly draft = signal<{
    name: string;
    sport: RouteSport;
    type: string | null;
  } | null>(null);
  /** The segment shown on the map and the profile. */
  protected readonly shown = signal<RouteSegment | null>(null);
  protected readonly stretch = computed(() => {
    const s = this.shown();
    return s && { from: s.from, to: s.to };
  });
  /** The point under the pointer, on the profile and on the map. */
  protected readonly hover = signal<number | null>(null);
  protected readonly mapHover = signal<number | null>(null);

  /** The weather stations the section below takes its values from. */
  protected readonly stations = computed<MapPlace[]>(() =>
    this.weather
      .stations()
      .flatMap(({ id, number, name, at }) =>
        at ? [{ id, number, label: `Stazione meteo ${number}: ${name}`, at }] : [],
      ),
  );
  /** The one whose popover is open on the map. */
  protected readonly station = signal<number | null>(null);

  private readonly line = viewChild<ElementRef<HTMLElement>>('line');

  protected readonly maxName = MAX_ROUTE_NAME;
  protected readonly kind = routeKind;
  protected readonly eBike = E_BIKE;
  protected readonly ui = {
    alert: ALERT,
    badge: badge(),
    danger: button('danger'),
    fieldLabel: FIELD_LABEL,
    heading: 'text-[22px] font-bold',
    input: INPUT,
    link: LINK,
    nameLink: NAME_LINK,
    primary: button('primary'),
    secondary: button('secondary'),
  };
  protected readonly chip = chip;
  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly grade = formatGrade;

  protected readonly heading = computed(
    () =>
      this.route()?.name ??
      (this.loading() || this.loadError() ? 'Percorso' : 'Percorso non trovato'),
  );

  protected readonly figures = computed(() => {
    const r = this.route();
    return r
      ? [
          { label: 'Distanza', value: formatDistance(r.length_m) },
          { label: 'Dislivello positivo', value: formatNumber(r.gain_m, 'm') },
          { label: 'Dislivello negativo', value: formatNumber(r.loss_m, 'm') },
        ].filter((f) => f.value !== '—')
      : [];
  });

  /** The line as the elevation profile reads a track: only places, no times. */
  protected readonly track = computed<GarminTrack | null>(() => {
    const r = this.route();
    if (!r) {
      return null;
    }
    const none = r.coordinates.map(() => null);
    return {
      activity_id: 0,
      started_at: r.imported_at,
      coordinates: r.coordinates,
      seconds: r.coordinates.map(() => 0),
      altitude_m: r.altitude_m,
      heart_rate: none,
      distance_m: r.distance_m,
      speed_mps: none,
      power_w: none,
      cadence_rpm: none,
    };
  });

  /** Answers to an older request are dropped. */
  private request = 0;

  constructor() {
    effect(() => void this.load(Number(this.id())));
  }

  /** Where a segment starts: 12400 -> "km 12,4". */
  protected start(segment: RouteSegment): string {
    return `km ${formatNumber(segment.from_m / 1000, '', 1)}`;
  }

  protected hoverMap(index: number | null): void {
    this.mapHover.set(index);
    if (index === null) {
      this.hover.set(null);
    }
  }

  /** Shows a segment on the map and the profile; pressed again, takes it away. */
  protected toggle(segment: RouteSegment): void {
    const show = this.shown() !== segment;
    this.shown.set(show ? segment : null);
    if (show) {
      // The list is below: on a phone the map is out of sight
      this.line()?.nativeElement.scrollIntoView?.({ block: 'nearest' });
    }
  }

  protected edit(route: PlannedRouteDetail): void {
    this.actionError.set(null);
    this.draft.set({ name: route.name, sport: route.sport, type: route.type });
  }

  protected typeName(name: string): void {
    this.draft.update((d) => d && { ...d, name });
  }

  protected chooseSport(sport: RouteSport | null): void {
    this.draft.update((d) => d && sport && { ...d, sport });
  }

  protected chooseType(type: string | null): void {
    this.draft.update((d) => d && { ...d, type });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const route = this.route();
    const draft = this.draft();
    const name = draft?.name.trim();
    if (!route || !draft || !name || this.busy()) {
      return;
    }
    const otherSport = draft.sport !== route.sport;
    // Another sport takes the type away by itself
    const otherType = draft.type !== (otherSport ? null : route.type);
    const changes = {
      ...(name !== route.name && { name }),
      ...(otherSport && { sport: draft.sport }),
      ...(otherType && { type: draft.type ?? '' }),
    };
    if (Object.keys(changes).length === 0) {
      this.draft.set(null);
      return;
    }
    await this.act('update', async (isLatest) => {
      const changed = await this.api.update(route.id, changes);
      if (!isLatest()) {
        return;
      }
      if (otherSport || otherType) {
        // Another sport has other segments, and an e-bike has none
        await this.load(route.id);
      } else {
        this.route.set({ ...route, name: changed.name });
        this.draft.set(null);
      }
    });
  }

  protected async remove(): Promise<void> {
    const route = this.route();
    if (
      !route ||
      this.busy() ||
      !this.confirm.ask(
        `Eliminare il percorso «${route.name}»? I tuoi segmenti e le attività non vengono toccati.`,
      )
    ) {
      return;
    }
    await this.act('delete', async (isLatest) => {
      await this.api.delete(route.id);
      if (isLatest()) {
        await this.router.navigate(['/routes']);
      }
    });
  }

  private async act(
    action: 'update' | 'delete',
    work: (isLatest: () => boolean) => Promise<void>,
  ): Promise<void> {
    const id = this.request;
    const isLatest = () => id === this.request;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await work(isLatest);
    } catch (error) {
      if (isLatest()) {
        this.actionError.set(describeRouteError(error, action));
      }
    } finally {
      if (isLatest()) {
        this.busy.set(false);
      }
    }
  }

  private async load(id: number): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.loadError.set(null);
    this.actionError.set(null);
    this.busy.set(false);
    this.draft.set(null);
    this.shown.set(null);
    this.hoverMap(null);
    this.station.set(null);
    this.route.set(null);
    try {
      const route = Number.isSafeInteger(id) ? await this.api.get(id) : null;
      if (request === this.request) {
        this.route.set(route);
      }
    } catch (error) {
      if (request === this.request) {
        this.loadError.set(describeRouteError(error, 'load'));
      }
    } finally {
      if (request === this.request) {
        this.loading.set(false);
      }
    }
  }
}
