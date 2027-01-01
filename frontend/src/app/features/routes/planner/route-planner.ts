import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Confirm } from '../../../core/confirm';
import { PageHeader } from '../../../shared/page-header';
import { ChipGroup, ChipOption } from '../../../shared/ui/chip-group';
import { ALERT, button, chip, FIELD_LABEL, INPUT, LINK } from '../../../shared/ui/ui-classes';
import { ElevationProfileView } from '../../activities/elevation-profile';
import { formatDistance, formatNumber, trackLength } from '../../activities/format';
import { PoiCard } from '../../poi/poi-card';
import { PoiForm } from '../../poi/poi-form';
import { MAX_POI_NAME, savedText } from '../../poi/poi.format';
import { MapPoi, PoiStore } from '../../poi/poi.store';
import { LAYERS_CHOICE, LayersChoice, linePlaces, MapLayers } from '../../layers/map-layers';
import type { PlaceId } from '../../layers/map-signs';
import { PlacePopover } from '../../layers/place-popover';
import { ConditionsStore } from '../conditions.store';
import { lineTrack } from '../line-track';
import { FigureRow } from '../../../shared/ui/figure-row';
import { RouteSportFields } from '../route-sport';
import { describeRouteError, MAX_ROUTE_NAME, routeSegmentSport } from '../routes.format';
import { PlannedRouteDetail, RouteDrawingIn, RoutesService, RouteSport } from '../routes.service';
import { waysBack } from '../way-back';
import * as drawing from './drawing';
import { DrawnLine, drawnClimb } from './drawn-line';
import { LegFailure, LegsStore } from './legs.store';
import { MapBox } from '../../../shared/map/map-box';
import { MapLeg, Margins, PlannerMap, PlannerView } from './planner-map';
import { PointList, Reorder } from './point-list';
import { SimilarTours, Tour, TourKind, TourSource } from './similar';
import type { Leavable } from './unsaved.guard';

/** GpxReader and RouteDrawing in the backend refuse a longer line. */
const MAX_LINE = 50_000;

/** Metres within which a point put by hand is on a point of interest. */
const ON_POI_M = 30;

/** Over the map: square on a phone, where it has only its icon. */
const TOOL = 'shadow max-md:h-11 max-md:w-11 max-md:px-0 disabled:opacity-100';

/** Around what is shown on a phone: the tools are at the left, the zoom at the right. */
const PHONE: Margins = { top: 64, right: 56, bottom: 48, left: 72 };

/** Why there is nothing to draw on. */
const CLOSED = {
  failed: 'Il server non risponde. Riprova tra poco.',
  unavailable: 'Qui non è possibile disegnare percorsi: manca il calcolo delle strade.',
  imported: 'Questo percorso viene da un file GPX: il suo tracciato non si può modificare.',
  missing: 'Percorso non trovato.',
  gone: 'Il tracciato da cui partire non c’è più.',
};

/** The pages of what a new route can start from. */
const EXITS: Record<TourKind, string> = {
  activity: 'activities',
  segment: 'segments',
  route: 'routes',
};

const WHY: Record<LegFailure, string> = {
  unavailable: 'il calcolo non risponde.',
  no_way: 'non c’è una strada o un sentiero che li unisce.',
  outside_area: 'la zona non è coperta dal calcolo delle strade.',
  too_far: 'ci sono più di 100 km: aggiungi un punto in mezzo.',
};

/**
 * Draws a route on the map: points placed by hand, joined by the ways of the routing engine. A new
 * one, or one drawn before.
 */
@Component({
  selector: 'app-route-planner',
  imports: [
    ChipGroup,
    NgTemplateOutlet,
    ElevationProfileView,
    MapBox,
    PageHeader,
    PlannerMap,
    PoiCard,
    PoiForm,
    PointList,
    FigureRow,
    RouteSportFields,
    RouterLink,
    PlacePopover,
  ],
  providers: [
    ConditionsStore,
    LegsStore,
    MapLayers,
    PoiStore,
    {
      provide: LAYERS_CHOICE,
      useValue: {
        key: 'zonedose.layers.planner',
        on: ['segments', 'webcams'],
      } satisfies LayersChoice,
    },
  ],
  host: { '(window:beforeunload)': 'beforeUnload($event)' },
  templateUrl: './route-planner.html',
})
export class RoutePlanner implements Leavable {
  private readonly api = inject(RoutesService);
  protected readonly layers = inject(MapLayers);
  private readonly tours = inject(SimilarTours);
  private readonly router = inject(Router);
  private readonly confirm = inject(Confirm);
  protected readonly legs = inject(LegsStore);

  /** `:id` in the address, bound by the router; not there for a new route. */
  readonly id = input<string>();
  /** `?activity=`, `?segment=` or `?route=` of a new route: what it starts from. */
  readonly activity = input<string>();
  readonly segment = input<string>();
  readonly route = input<string>();
  private readonly source = computed<TourSource | null>(() => {
    const [activity, segment, route] = [this.activity(), this.segment(), this.route()];
    return activity
      ? { kind: 'activity', id: Number(activity) }
      : segment
        ? { kind: 'segment', id: Number(segment) }
        : route
          ? { kind: 'route', id: Number(route) }
          : null;
  });

  protected readonly state = signal<
    'loading' | 'ready' | 'unavailable' | 'failed' | 'imported' | 'missing' | 'gone'
  >('loading');
  /** The route as it is saved, with its points as they were opened. */
  private readonly original = signal<{
    route: PlannedRouteDetail;
    points: drawing.Waypoints;
  } | null>(null);
  /** The similar tour as it was opened: until something changes, there is nothing to lose. */
  private readonly given = signal<{ name: string; points: drawing.Waypoints } | null>(null);
  /** The line to show when the map is there. */
  private readonly opened = signal<[number, number][] | null>(null);
  protected readonly sport = signal<RouteSport | null>(null);
  protected readonly type = signal<string | null>(null);
  protected readonly name = signal('');
  protected readonly history = signal(drawing.EMPTY);
  protected readonly points = computed(() => this.history().now);
  /** Whether the next points are joined by straight lines. */
  protected readonly straight = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  private saved = false;

  /** The point being kept as a point of interest, by its id. */
  private keeping: number | null = null;

  private readonly openId = signal<number | null>(null);
  /** The position of the point whose menu is open; null for none. */
  protected readonly open = computed(() => {
    const index = this.points().findIndex((p) => p.id === this.openId());
    return index < 0 ? null : index;
  });

  protected readonly menu = computed(() => {
    const index = this.open();
    return index === null
      ? null
      : { index, label: this.pointLabel(index), ...this.points()[index] };
  });

  protected readonly pois = inject(PoiStore);
  /** What is under the map besides the menu of a point: one thing at a time. */
  protected readonly under = signal<
    | { show: 'poi'; poi: MapPoi }
    | { show: 'form'; at: drawing.Place; altitude: number | null }
    | { show: 'layer'; id: PlaceId }
    | { show: 'saved'; text: string }
    | null
  >(null);
  protected readonly card = computed(() => {
    const under = this.under();
    return under?.show === 'poi' ? under.poi : null;
  });
  protected readonly form = computed(() => {
    const under = this.under();
    return under?.show === 'form' ? under : null;
  });
  /** The weather station or the webcam shown, while it is on the map. */
  protected readonly place = computed(() => {
    const under = this.under();
    return under?.show === 'layer'
      ? (this.layers.places().find((p) => p.id === under.id) ?? null)
      : null;
  });
  protected readonly notice = computed(() => {
    const under = this.under();
    return under?.show === 'saved' ? under.text : null;
  });

  /** The way back: where the route goes again over a way already gone, and its detours. */
  protected readonly back = computed(() => {
    const points = this.points();
    const legs = this.legs
      .legs()
      .flatMap((l, i) =>
        l.status === 'ready'
          ? [{ line: l.leg.coordinates, back: points[i + 1]?.back ?? false }]
          : [],
      );
    return waysBack(
      legs.map((l) => l.line),
      legs.map((l) => l.back),
    );
  });
  protected readonly view = computed<PlannerView>(() => {
    const points = this.points();
    return {
      points,
      open: this.open(),
      back: this.back(),
      legs: this.legs.legs().flatMap((l, i): MapLeg[] => {
        const [from, to] = [points[i], points[i + 1]];
        if (!from || !to) {
          // The points have just changed: the legs follow
          return [];
        }
        return l.status === 'ready'
          ? [{ state: 'ready' as const, coordinates: l.leg.coordinates }]
          : [
              {
                state: l.status,
                coordinates: [
                  [from.lon, from.lat],
                  [to.lon, to.lat],
                ] as [number, number][],
              },
            ];
      }),
    };
  });

  /** The line in the figures and the profile: the last whole one, while a leg is being worked out. */
  protected readonly line = linkedSignal<
    { enough: boolean; line: DrawnLine | null },
    DrawnLine | null
  >({
    source: () => ({ enough: this.points().length > 1, line: this.legs.line() }),
    computation: ({ enough, line }, previous) =>
      enough ? (line ?? previous?.value ?? null) : null,
  });
  /** What is shown is of before the last change. */
  protected readonly stale = computed(() => this.line() !== null && this.legs.line() === null);
  protected readonly track = computed(() => {
    const line = this.line();
    return line && lineTrack(line);
  });
  protected readonly hasAltitudes = computed(
    () => this.line()?.altitude_m.some((a) => a !== null) ?? false,
  );
  protected readonly marks = computed(() =>
    (this.line()?.at ?? []).map((index, i) => ({
      index,
      label: drawing.pointSign(i, this.points().length),
    })),
  );
  protected readonly figures = computed(() => {
    const line = this.line();
    if (!line) {
      return null;
    }
    const climb = drawnClimb(line);
    return [
      { label: 'Distanza', value: formatDistance(line.distance_m.at(-1) ?? 0) },
      { label: 'D+', value: formatNumber(climb?.gain ?? null, 'm') },
      { label: 'D−', value: formatNumber(climb?.loss ?? null, 'm') },
    ];
  });

  /** What each point is, beside it in the list. */
  protected readonly notes = computed(() => {
    const line = this.line();
    const last = this.points().length - 1;
    return this.points().map((_, i) => {
      if (i === 0) {
        return 'Partenza';
      }
      if (i === last) {
        return 'Arrivo';
      }
      // Of the line before the last change, the points are others
      return line && !this.stale() ? formatDistance(line.distance_m[line.at[i]]) : '';
    });
  });

  /** The map was touched before there was a sport. */
  private readonly asked = signal(false);
  protected readonly sportMissing = computed(() => this.asked() && !this.sport());

  /** The point under the pointer, on the profile and on the map. */
  protected readonly hover = signal<number | null>(null);
  protected readonly mapHover = signal<number | null>(null);

  protected readonly problems = computed(() =>
    this.legs.failed().map(({ leg, why }) => ({
      leg,
      text: `Tra ${this.sign(leg)} e ${this.sign(leg + 1)} ${WHY[why]}`,
      canBeStraight: why !== 'too_far',
    })),
  );
  protected readonly canRetry = computed(() =>
    this.legs.failed().some((f) => f.why === 'unavailable'),
  );
  protected readonly full = computed(() => this.points().length >= drawing.MAX_POINTS);
  protected readonly loop = computed(() => drawing.isLoop(this.points()));
  protected readonly tooLong = computed(
    () => (this.legs.line()?.coordinates.length ?? 0) > MAX_LINE,
  );
  /** There is a line to save, if only the name were there. */
  protected readonly worthSaving = computed(() => {
    const line = this.legs.line();
    return line !== null && this.changed() && (line.distance_m.at(-1) ?? 0) > 0 && !this.saving();
  });
  protected readonly canSave = computed(
    () => this.worthSaving() && !this.tooLong() && this.name().trim().length > 0,
  );

  /** Whether there is something that is not saved. */
  private readonly changed = computed(() => {
    const original = this.original();
    if (!original) {
      return this.points().length > 0;
    }
    const { route, points } = original;
    return (
      this.points() !== points ||
      this.name().trim() !== route.name ||
      this.sport() !== route.sport ||
      this.type() !== route.type
    );
  });

  /** Where "Esci" goes. */
  protected readonly exit = computed(() => {
    const source = this.source();
    return this.id()
      ? `/routes/${this.id()}`
      : source
        ? `/${EXITS[source.kind]}/${source.id}`
        : '/routes';
  });

  /** The map is the page and the boxes are over it: Tailwind's `md`. */
  protected readonly wide = signal(false);

  /** The panel of a phone: open or down to its first row, and which of its parts is shown. */
  protected readonly raised = signal(true);
  protected readonly tab = signal<'details' | 'profile'>('details');
  protected readonly tabs = computed<ChipOption[]>(() => [
    { value: 'details', label: 'Percorso' },
    { value: 'profile', label: 'Profilo' },
  ]);
  /** Something touched on the map has the place of the panel. */
  protected readonly touching = computed(
    () =>
      this.menu() !== null || this.card() !== null || this.form() !== null || this.place() !== null,
  );
  /** There is something to say over the panel, or in its place. */
  protected readonly above = computed(
    () => this.touching() || this.notice() !== null || this.full() || this.problems().length > 0,
  );

  /** What can be done to the whole drawing; on a phone only the icons are seen. */
  protected readonly toolbar = computed(() => {
    const [{ past, future }, count] = [this.history(), this.points().length];
    return [
      {
        label: 'Annulla',
        icon: 'M7 4 3 8l4 4M3 8h9a4 4 0 0 1 0 8H8',
        disabled: past.length === 0,
        run: () => this.undo(),
      },
      {
        label: 'Ripeti',
        icon: 'm13 4 4 4-4 4M17 8H8a4 4 0 0 0 0 8h4',
        disabled: future.length === 0,
        run: () => this.redo(),
      },
      {
        label: 'Torna alla partenza',
        icon: 'M4 10a6 6 0 1 1 2 4.500M4 5v5h5',
        disabled: count < 2 || this.loop() || this.full(),
        run: () => this.closeLoop(),
      },
      {
        label: 'Andata e ritorno',
        icon: 'M3 7h13m-3-3 3 3-3 3M17 13H4m3-3-3 3 3 3',
        disabled: count < 2 || count * 2 - 1 > drawing.MAX_POINTS,
        run: () => this.outAndBack(),
      },
      {
        label: 'Linea dritta',
        icon: 'M6 14 14 6M3.500 16.500h.01M16.500 3.500h.01',
        disabled: false,
        on: this.straight(),
        run: () => this.straight.update((on) => !on),
      },
    ];
  });
  private readonly map = viewChild(PlannerMap);
  private readonly left = viewChild<ElementRef<HTMLElement>>('left');
  private readonly tools = viewChild<ElementRef<HTMLElement>>('tools');
  private readonly bottom = viewChild<ElementRef<HTMLElement>>('bottom');
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly closed = computed(() => {
    const state = this.state();
    return state === 'loading' || state === 'ready' ? null : CLOSED[state];
  });
  protected readonly heading = computed(() => (this.id() ? 'Modifica il tracciato' : 'Pianifica'));

  protected readonly maxName = MAX_ROUTE_NAME;
  protected readonly maxPoints = drawing.MAX_POINTS;
  protected readonly chip = chip;
  /** On what is over the map beside the boxes. */
  protected readonly over = 'pointer-events-auto w-full max-w-xl shrink-0';
  protected readonly ui = {
    alert: ALERT,
    fieldLabel: FIELD_LABEL,
    input: INPUT,
    link: LINK,
    primary: button('primary'),
    secondary: button('secondary'),
    tool: `${button('secondary')} ${TOOL} disabled:text-muted`,
    toolOn: `${button('primary')} ${TOOL}`,
    danger: button('danger'),
  };

  constructor() {
    const query = globalThis.matchMedia?.('(min-width: 48rem)');
    if (query) {
      const follow = () => this.wide.set(query.matches);
      follow();
      query.addEventListener('change', follow);
      inject(DestroyRef).onDestroy(() => query.removeEventListener('change', follow));
    }
    // Also while they are off: the map starts where they are
    void this.layers.load();
    effect(() => this.layers.sport.set(routeSegmentSport(this.sport(), this.type())));
    this.layers.follow(() => {
      const line = this.line();
      return line && linePlaces(line);
    });
    effect(() => {
      const id = this.id();
      untracked(() => void (id ? this.load(Number(id)) : this.start()));
    });
    effect(() => {
      const [points, sport, type] = [this.points(), this.sport(), this.type()];
      if (sport) {
        untracked(() => this.legs.update(points, sport, type));
      }
    });
    effect(() => {
      const opened = this.opened();
      if (this.map()?.ready() && opened) {
        this.map()?.fit(opened, this.margins());
      }
    });
    effect(() => {
      // Where the person usually goes, whatever the sport: choosing it later does not move the map
      const segments = this.layers.all();
      const map = this.map();
      if (map?.ready() && segments.length > 0 && untracked(this.points).length === 0) {
        map.fit(
          segments.flatMap((s) => [...s.coordinates]),
          this.margins(),
        );
      }
    });
  }

  protected add(place: drawing.Place, name = this.nameAt(place)): void {
    if (!this.sport()) {
      this.asked.set(true);
      this.askFor('[name=route-sport]');
      return;
    }
    this.apply((h) => drawing.add(h, place, this.straight(), name));
    this.closeMenu();
  }

  protected insert({ leg, place }: { leg: number; place: drawing.Place }): void {
    this.apply((h) => drawing.insert(h, leg, place, this.nameAt(place)));
    this.closeMenu();
  }

  protected move(index: number, place: drawing.Place): void {
    this.apply((h) => drawing.move(h, index, place, this.nameAt(place)));
  }

  protected reorder({ from, to }: Reorder): void {
    this.apply((h) => drawing.reorder(h, from, to));
  }

  protected remove(index: number): void {
    this.apply((h) => drawing.remove(h, index));
  }

  protected toggleStraight(index: number): void {
    this.apply((h) => drawing.toggleStraight(h, index));
  }

  protected closeLoop(): void {
    this.apply((h) => drawing.closeLoop(h, this.straight()));
  }

  protected outAndBack(): void {
    this.apply(drawing.outAndBack);
  }

  protected undo(): void {
    this.apply(drawing.undo);
  }

  protected redo(): void {
    this.apply(drawing.redo);
  }

  /** Opens the menu of a point; pressed again, closes it. */
  protected toggle(index: number): void {
    this.under.set(null);
    this.openId.set(this.open() === index ? null : this.points()[index].id);
    if (this.open() !== null) {
      const { lon, lat } = this.points()[index];
      this.uncover([lon, lat]);
    }
  }

  protected pointLabel(index: number): string {
    return drawing.pointLabel(index, this.points().length);
  }

  private sign(index: number): string {
    return drawing.pointSign(index, this.points().length);
  }

  /** The point of interest a place is on, of those on the map. */
  private nameAt(place: drawing.Place): string | undefined {
    let near = ON_POI_M;
    let name: string | undefined;
    for (const poi of this.pois.visible()) {
      const far = trackLength([[...place], poi.at]);
      if (far <= near) {
        [near, name] = [far, poi.name];
      }
    }
    return name;
  }

  protected centre(index: number): void {
    const { lon, lat } = this.points()[index];
    this.map()?.centre([lon, lat], this.margins());
  }

  /** To the home, or to where the person is. */
  protected goTo(place: drawing.Place): void {
    this.map()?.centre(place, this.margins(), true);
  }

  /** Brings a field of the details in sight, ready to be filled. */
  private askFor(field: string): void {
    this.raised.set(true);
    this.tab.set('details');
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>(field)?.focus(), {
      injector: this.injector,
    });
  }

  /** "Salva" of the panel, which may be closed: what is missing is asked for. */
  protected saveOrAsk(event: Event): void {
    if (this.canSave()) {
      void this.save(event);
    } else {
      this.askFor('#route-form input');
    }
  }

  /** What was touched stays in sight, also with its card open. */
  private uncover(place: drawing.Place): void {
    afterNextRender(() => this.map()?.uncover(place, this.margins()), {
      injector: this.injector,
    });
  }

  /** What the boxes cover of the map now. */
  private margins(): Margins {
    const [left, tools, bottom] = [this.left(), this.tools(), this.bottom()].map((box) =>
      box?.nativeElement.getBoundingClientRect(),
    );
    const map = this.left()?.nativeElement.parentElement?.getBoundingClientRect();
    if (!left || !tools || !bottom || !map) {
      // A phone: nothing over the map but the buttons
      return PHONE;
    }
    // More above and below than beside: a point is a circle, a point of interest a drop
    return {
      top: tools.bottom - map.top + 40,
      right: 64,
      bottom: map.bottom - bottom.top + 24,
      left: left.right - map.left + 24,
    };
  }

  /** Leaves nothing open under the map. */
  protected closeMenu(): void {
    this.openId.set(null);
    this.under.set(null);
  }

  protected pick(poi: MapPoi): void {
    this.openId.set(null);
    this.under.set({ show: 'poi', poi });
    this.uncover(poi.at);
  }

  /** Shows a weather station or a webcam; pressed again, closes it. */
  protected pickPlace(id: PlaceId): void {
    const open = this.place()?.id === id;
    this.closeMenu();
    const place = this.layers.places().find((p) => p.id === id);
    if (!open && place) {
      this.under.set({ show: 'layer', id });
      this.uncover(place.at);
    }
  }

  /** A point of the route, to keep as a place of its own. */
  protected keep(index: number): void {
    this.keeping = this.points()[index].id;
    const { lon, lat } = this.points()[index];
    const line = this.legs.line();
    const altitude = line?.altitude_m[line.at[index]] ?? null;
    this.openId.set(null);
    this.under.set({
      show: 'form',
      at: [lon, lat],
      altitude: altitude === null ? null : Math.round(altitude),
    });
  }

  protected kept(name: string): void {
    const at = this.form()?.at;
    const index = this.points().findIndex(
      // Moved in the meantime, it is not there any more
      (p) => p.id === this.keeping && p.lon === at?.[0] && p.lat === at[1],
    );
    if (index >= 0) {
      this.history.update((h) => drawing.rename(h, index, name));
    }
    this.under.set({ show: 'saved', text: savedText(name, this.pois.shown().has('mine')) });
  }

  protected hoverMap(index: number | null): void {
    this.mapHover.set(index);
    if (index === null) {
      this.hover.set(null);
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const line = this.legs.line();
    const sport = this.sport();
    if (!line || !sport || !this.canSave()) {
      return;
    }
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const drawn: RouteDrawingIn = {
        name: this.name().trim(),
        sport,
        type: this.type(),
        points: this.points().map(({ lon, lat, straight, back, name }, i) => ({
          lon,
          lat,
          straight,
          ...(back && { back }),
          // Those of OpenStreetMap have no limit
          ...(name && { name: name.slice(0, MAX_POI_NAME) }),
          at: line.at[i],
        })),
        coordinates: line.coordinates,
        altitude_m: line.altitude_m,
      };
      const original = this.original();
      const route = original
        ? await this.api.redraw(original.route.id, drawn)
        : await this.api.draw(drawn);
      this.saved = true;
      await this.router.navigate(['/routes', route.id]);
    } catch (error) {
      this.saveError.set(describeRouteError(error, this.original() ? 'redraw' : 'draw'));
      // Where it is said
      this.raised.set(true);
      this.tab.set('details');
    } finally {
      this.saving.set(false);
    }
  }

  canLeave(): boolean {
    return (
      !this.unsaved() ||
      this.confirm.ask(
        this.original()
          ? 'Le modifiche al percorso non sono salvate. Vuoi uscire e perderle?'
          : 'Il percorso disegnato non è salvato. Vuoi uscire e perderlo?',
      )
    );
  }

  /** Closing the tab, or loading the page again: the browser asks in its own words. */
  protected beforeUnload(event: Event): void {
    if (this.unsaved()) {
      event.preventDefault();
    }
  }

  private unsaved(): boolean {
    const given = this.given();
    const untouched =
      given !== null && this.points() === given.points && this.name() === given.name;
    return !this.saved && !untouched && this.changed();
  }

  private apply(change: (h: drawing.History) => drawing.History): void {
    if (this.saving()) {
      // It would not be in what is saved
      return;
    }
    this.history.update(change);
    // Positions in the line that was there
    this.hoverMap(null);
  }

  private async start(): Promise<void> {
    try {
      const source = this.source();
      const [can, tour] = await Promise.all([
        this.api.planner(),
        source && this.tours.load(source),
      ]);
      if (!can || (source && !tour)) {
        this.state.set(can ? 'gone' : 'unavailable');
        return;
      }
      if (tour) {
        this.given.set({ name: tour.name, points: this.show(tour) });
      }
      this.state.set('ready');
    } catch {
      this.state.set('failed');
    }
  }

  /** Works without the engine too: the legs there are come from the route. */
  private async load(id: number): Promise<void> {
    try {
      const route = await this.api.get(id);
      if (!route?.drawing) {
        this.state.set(route ? 'imported' : 'missing');
        return;
      }
      this.original.set({ route, points: this.show(route) });
      this.state.set('ready');
    } catch {
      this.state.set('failed');
    }
  }

  /** Puts a tour on the page, with the legs it has. */
  private show(tour: Tour): drawing.Waypoints {
    const points = this.legs.load(tour);
    this.history.set({ ...drawing.EMPTY, now: points });
    this.sport.set(tour.sport);
    this.type.set(tour.type);
    this.name.set(tour.name);
    this.opened.set(tour.coordinates);
    // Nothing to ask for: the map first
    this.raised.set(false);
    return points;
  }
}
