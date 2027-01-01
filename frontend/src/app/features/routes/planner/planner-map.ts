import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

// Types only: MapLibre itself is loaded on demand
import type { GeoJSONSource, LayerSpecification, MapMouseEvent, Marker } from 'maplibre-gl';

import { CORAL, MUTED, NAVY, WHITE } from '../../../shared/charts/palette';
import { MapButtons } from '../../../shared/map/map-buttons';
import {
  firstBase,
  MapStyleChoice,
  MapStyleId,
  overBase,
  styleSwitcher,
} from '../../../shared/map/map-styles';
import { AOSTA_VALLEY, loadMapLibre, mapGestures } from '../../../shared/map/maplibre';
import { TERRAIN_ATTRIBUTION } from '../../../shared/map/terrain-tiles';
import { nearestOnTrack, trackView } from '../../activities/track-map';
import { LayersPanel } from '../../layers/layers-panel';
import { MapPlace, MapSegment, PlaceId, segmentsData, segmentsLayer } from '../../layers/map-signs';
import { installPlaces } from '../../layers/place-markers';
import { HomeButton } from '../../poi/home-button';
import { installPoiLayer, NAME_OFFSET } from '../../poi/poi-layer';
import type { MapPoi } from '../../poi/poi.store';
import { wayBackData, wayBackLayer } from '../way-back';
import { Place, pointLabel, pointSign, Waypoints } from './drawing';
import { LocateButton } from './locate-button';

/** One leg as drawn: its way once there is one, or else only its two ends. */
export interface MapLeg {
  state: 'ready' | 'pending' | 'failed';
  coordinates: readonly [number, number][];
}

export interface PlannerView {
  points: Waypoints;
  legs: readonly MapLeg[];
  /** The stretches gone a second time, the other way round. */
  back: readonly (readonly [number, number][])[];
  /** The point whose menu is open, by position. */
  open: number | null;
}

/** What the person does on the map; legs and points are counted from 0. */
export interface PlannerMapEvents {
  add(place: Place): void;
  insert(leg: number, place: Place): void;
  move(index: number, place: Place): void;
  /** A point was pressed. */
  open(index: number): void;
  /** Where the pointer is on the line; null beside it. */
  hover(place: Place | null): void;
  /** A point of interest was pressed, by its key. */
  pick(key: string): void;
  /** A weather station or a webcam was pressed. */
  place(id: PlaceId): void;
  /** Whether the map is too far for the points of interest to be on it. */
  far(far: boolean): void;
}

export interface PlannerMapHandle {
  show(view: PlannerView): void;
  segments(segments: readonly MapSegment[]): void;
  /** Draws the points of interest. */
  pois(pois: readonly MapPoi[]): void;
  /** Draws the weather stations and the webcams; `open` is the one shown. */
  places(places: readonly MapPlace[], open: PlaceId | null): void;
  /** Marks a place of the line, or takes the mark away (null). */
  position(place: Place | null): void;
  /** Changes the map under the drawing; false when that style cannot be had. */
  setStyle(id: MapStyleId): Promise<boolean>;
  /** Brings these places into view, between the boxes. */
  fit(coordinates: readonly [number, number][], margins: Margins): void;
  /** Moves the map, if a box covers this place. */
  uncover(place: Place, margins: Margins): void;
  /** Puts a place in the middle of what the boxes leave free; `near` enough to see it well. */
  centre(place: Place, margins: Margins, near?: boolean): void;
  /** Marks where the person is. */
  here(place: Place): void;
  remove(): void;
}

/** Zoom at least this much on a place to see it well. */
const NEAR_ZOOM = 14;
const FIT = { maxZoom: 13, animate: false };

/** Pixels from each side of the map that boxes cover, or that are too near the edge. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_BOXES: Margins = { top: 48, right: 56, bottom: 48, left: 48 };

/** How far the map has to go for a place on it to be out of the boxes; [0, 0] when it is already. */
export function wayOut(
  at: { x: number; y: number },
  size: { width: number; height: number },
  { top, right, bottom, left }: Margins,
): [number, number] {
  const along = (p: number, from: number, to: number) =>
    // No room between the boxes: better to leave it where it is
    from > to ? 0 : p < from ? p - from : p > to ? p - to : 0;
  return [along(at.x, left, size.width - right), along(at.y, top, size.height - bottom)];
}
/** Pixels around a click that still hit the line: a finger is not a needle. */
const HIT = 10;
const ROUND = { 'line-join': 'round', 'line-cap': 'round' } as const;

/** The drawing over the base: the person's segments navy and thin, the route coral on top, striped where it comes back, dashed where it has no way yet. */
export function plannerLayers(): LayerSpecification[] {
  return [
    segmentsLayer(3),
    {
      id: 'outline',
      type: 'line',
      source: 'legs',
      layout: ROUND,
      paint: { 'line-color': WHITE, 'line-width': 8 },
    },
    {
      id: 'ways',
      type: 'line',
      source: 'legs',
      filter: ['==', ['get', 'state'], 'ready'],
      layout: ROUND,
      paint: { 'line-color': CORAL, 'line-width': 4.5 },
    },
    wayBackLayer(4.5),
    {
      id: 'waiting',
      type: 'line',
      source: 'legs',
      filter: ['==', ['get', 'state'], 'pending'],
      paint: { 'line-color': CORAL, 'line-width': 3, 'line-dasharray': [1.5, 1.5] },
    },
    {
      id: 'missing',
      type: 'line',
      source: 'legs',
      filter: ['==', ['get', 'state'], 'failed'],
      paint: { 'line-color': MUTED, 'line-width': 3, 'line-dasharray': [1.5, 1.5] },
    },
    // Where the person is: the halo tells it from the mark of the line
    {
      id: 'here-halo',
      type: 'circle',
      source: 'here',
      paint: { 'circle-radius': 18, 'circle-color': NAVY, 'circle-opacity': 0.2 },
    },
    {
      id: 'here',
      type: 'circle',
      source: 'here',
      paint: {
        'circle-radius': 7,
        'circle-color': NAVY,
        'circle-stroke-color': WHITE,
        'circle-stroke-width': 2.5,
      },
    },
    {
      id: 'position',
      type: 'circle',
      source: 'position',
      paint: {
        'circle-radius': 7,
        'circle-color': NAVY,
        'circle-stroke-color': WHITE,
        'circle-stroke-width': 2.5,
      },
    },
  ];
}

/** The map a route is drawn on. Behind a service, as TrackMapRenderer is, so the page can be tested without it. */
@Injectable({ providedIn: 'root' })
export class PlannerMapRenderer {
  /** An empty map in the element; null when the browser cannot show it. */
  async render(
    element: HTMLElement,
    events: PlannerMapEvents,
    style: MapStyleId = 'standard',
  ): Promise<PlannerMapHandle | null> {
    const [maplibre, first] = await Promise.all([loadMapLibre(), firstBase(style)]);
    type Data = Extract<Parameters<GeoJSONSource['setData']>[0], object>;
    const empty: Data = { type: 'FeatureCollection', features: [] };
    const data: Record<'segments' | 'legs' | 'back' | 'here' | 'position', Data> = {
      segments: empty,
      legs: empty,
      back: empty,
      here: empty,
      position: empty,
    };
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        ...mapGestures(),
        // The map is the page: the wheel and one finger have nothing else to scroll
        cooperativeGestures: false,
        ...AOSTA_VALLEY,
        // Two clicks are two points
        doubleClickZoom: false,
        // North stays up and the map flat: placing points on a tilted one is not precise
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: { compact: false, customAttribution: TERRAIN_ATTRIBUTION },
        style: overBase(first.base, {
          sources: Object.fromEntries(
            Object.keys(data).map((name) => [name, { type: 'geojson' as const, data: empty }]),
          ),
          layers: plannerLayers(),
        }),
      });
    } catch (error) {
      // No WebGL in this browser: MapLibre cannot create its context
      console.error('The planner map cannot be created', error);
      return null;
    }
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
    map.getCanvas().style.cursor = 'crosshair';

    let loaded = false;
    const pointData = (place: Place): Data => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [...place] },
    });
    const draw = (name: keyof typeof data, next: Data) => {
      data[name] = next;
      if (loaded) {
        (map.getSource(name) as GeoJSONSource | undefined)?.setData(next);
      }
    };
    map.on('load', () => {
      loaded = true;
      for (const name of Object.keys(data) as (keyof typeof data)[]) {
        draw(name, data[name]);
      }
    });

    const name = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    const pois = installPoiLayer(map, {
      before: 'here-halo',
      name: new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: NAME_OFFSET }),
      pick: (key) => events.pick(key),
      far: (far) => events.far(far),
    });

    const hit = ({ x, y }: { x: number; y: number }, layers: string[]) =>
      loaded
        ? map.queryRenderedFeatures(
            [
              [x - HIT, y - HIT],
              [x + HIT, y + HIT],
            ],
            { layers: layers.filter((id) => map.getLayer(id)) },
          )[0]
        : undefined;
    const placeOf = (event: MapMouseEvent): Place => {
      const { lng, lat } = event.lngLat.wrap();
      return [lng, lat];
    };

    map.on('click', (event) => {
      if (pois.press(event.point)) {
        // On a sign: it adds no point
        return;
      }
      const leg = hit(event.point, ['ways', 'missing']);
      if (leg) {
        events.insert(Number(leg.properties['leg']), placeOf(event));
      } else {
        events.add(placeOf(event));
      }
    });

    let onLine = false;
    map.on('mousemove', (event) => {
      const way = hit(event.point, ['ways']);
      if (way || onLine) {
        events.hover(way ? placeOf(event) : null);
      }
      onLine = way !== undefined;
      const segment = way || pois.at(event.point) ? undefined : hit(event.point, ['segments']);
      if (segment) {
        name.setLngLat(event.lngLat).setText(String(segment.properties['name'])).addTo(map);
      } else {
        name.remove();
      }
    });
    map.on('mouseout', () => {
      name.remove();
      onLine = false;
      events.hover(null);
    });

    // The points are HTML: buttons for the keyboard too, and text drawn by
    // MapLibre would need fonts from one more server
    const markers = new Map<number, { marker: Marker; button: HTMLButtonElement; index: number }>();
    const createPoint = (id: number, at: [number, number]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className =
        'flex h-8 w-8 cursor-grab items-center justify-center rounded-full border-2 border-white bg-navy text-sm font-bold text-white shadow-md aria-expanded:border-navy aria-expanded:bg-white aria-expanded:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral';
      const marker = new maplibre.Marker({ element: button, draggable: true })
        .setLngLat(at)
        .addTo(map);
      const point = { marker, button, index: 0 };
      let dragged = false;
      marker.on('dragstart', () => (dragged = true));
      marker.on('dragend', () => {
        const { lng, lat } = marker.getLngLat().wrap();
        events.move(point.index, [lng, lat]);
        // The click of the same press comes right after
        setTimeout(() => (dragged = false));
      });
      button.addEventListener('click', (event) => {
        // Not a click on the map under it
        event.stopPropagation();
        if (!dragged) {
          events.open(point.index);
        }
      });
      markers.set(id, point);
      return point;
    };

    const places = installPlaces(
      map,
      (element) => new maplibre.Marker({ element }),
      (id) => events.place(id),
    );

    return {
      show: ({ points, legs, back, open }) => {
        const ids = new Set(points.map((p) => p.id));
        for (const [id, { marker }] of markers) {
          if (!ids.has(id)) {
            marker.remove();
            markers.delete(id);
          }
        }
        points.forEach((p, index) => {
          const at: [number, number] = [p.lon, p.lat];
          const point = markers.get(p.id) ?? createPoint(p.id, at);
          point.index = index;
          point.marker.setLngLat(at);
          point.button.textContent = pointSign(index, points.length);
          point.button.setAttribute(
            'aria-label',
            [pointLabel(index, points.length), p.name].filter(Boolean).join(', '),
          );
          point.button.setAttribute('aria-expanded', String(index === open));
        });
        draw('back', wayBackData(back));
        draw('legs', {
          type: 'FeatureCollection',
          features: legs.map(({ state, coordinates }, leg) => ({
            type: 'Feature',
            properties: { leg, state },
            geometry: { type: 'LineString', coordinates: [...coordinates] },
          })),
        });
      },
      segments: (segments) => draw('segments', segmentsData(segments)),
      places: (shown, open) => {
        places.show(shown);
        places.open(open);
      },
      pois: pois.show,
      position: (place) => draw('position', place ? pointData(place) : empty),
      here: (place) => draw('here', pointData(place)),
      setStyle: styleSwitcher(map, first.id),
      fit: (coordinates, margins) => {
        if (coordinates.length > 0) {
          const view = trackView(coordinates);
          const { clientWidth, clientHeight } = map.getContainer();
          const room =
            clientWidth - margins.left - margins.right > 100 &&
            clientHeight - margins.top - margins.bottom > 100;
          map.fitBounds('bounds' in view ? view.bounds : [view.center, view.center], {
            ...FIT,
            padding: room ? margins : NO_BOXES,
          });
        }
      },
      uncover: (place, margins) => {
        // A panel may have just opened under it
        map.resize();
        const { clientWidth: width, clientHeight: height } = map.getContainer();
        const by = wayOut(map.project([...place]), { width, height }, margins);
        if (by[0] !== 0 || by[1] !== 0) {
          map.panBy(by);
        }
      },
      centre: ([lon, lat], { top, right, bottom, left }, near = false) =>
        map.easeTo({
          center: [lon, lat],
          offset: [(left - right) / 2, (top - bottom) / 2],
          ...(near ? { zoom: Math.max(map.getZoom(), NEAR_ZOOM) } : {}),
        }),
      remove: () => map.remove(),
    };
  }
}

/** The map to draw on: it shows the drawing it is given, and says what the person does. */
@Component({
  selector: 'app-planner-map',
  imports: [HomeButton, LayersPanel, LocateButton, MapButtons],
  host: { class: 'block' },
  template: `
    <div class="relative h-full w-full overflow-hidden">
      <div #map class="h-full w-full" role="region" aria-label="Mappa su cui disegnare"></div>
      @if (status() === 'ready') {
        <app-map-buttons class="md:[--notice-top:7.875rem]" [failed]="styleFailed()">
          @if (pois()) {
            <app-layers-panel [far]="far()" />
          }
          <app-home-button (pressed)="sought.emit($event)" />
          <app-locate-button (found)="locate($event)" />
        </app-map-buttons>
      }
      @if (status() === 'failed' || status() === 'unavailable') {
        <p
          class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted"
        >
          {{
            status() === 'failed'
              ? 'Non è stato possibile caricare la mappa.'
              : 'Il browser non riesce a mostrare la mappa (WebGL non disponibile).'
          }}
        </p>
      }
    </div>
  `,
})
export class PlannerMap {
  readonly view = input.required<PlannerView>();
  readonly segments = input<readonly MapSegment[]>([]);
  /** The points of interest switched on; null for a map without them. */
  readonly pois = input<readonly MapPoi[] | null>(null);
  /** The weather stations and the webcams switched on. */
  readonly places = input<readonly MapPlace[]>([]);
  /** The one shown. */
  readonly place = input<PlaceId | null>(null);
  /** The whole line, for the place under the pointer. */
  readonly line = input<readonly [number, number][]>([]);
  /** A position in the line pointed at elsewhere. */
  readonly position = input<number | null>(null);

  readonly added = output<Place>();
  readonly inserted = output<{ leg: number; place: Place }>();
  readonly moved = output<{ index: number; place: Place }>();
  readonly opened = output<number>();
  /** A point of interest was pressed. */
  readonly picked = output<MapPoi>();
  /** A weather station or a webcam was pressed. */
  readonly placePicked = output<PlaceId>();
  /** A place to bring into view: the home, or where the person is. */
  readonly sought = output<Place>();
  /** The position in the line under the pointer; null beside it. */
  readonly hover = output<number | null>();

  protected readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  /** The style chosen could not be loaded: the map is still the one before. */
  protected readonly styleFailed = signal(false);
  /** The map is too far for the points of interest to be on it. */
  protected readonly far = signal(false);

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(PlannerMapRenderer);
  private readonly style = inject(MapStyleChoice).chosen;
  private readonly handle = signal<PlannerMapHandle | null>(null);
  private last: number | null = null;

  constructor() {
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      this.handle()?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      let drawn: PlannerMapHandle | null;
      try {
        drawn = await this.renderer.render(
          this.element().nativeElement,
          {
            add: (place) => this.added.emit(place),
            insert: (leg, place) => this.inserted.emit({ leg, place }),
            move: (index, place) => this.moved.emit({ index, place }),
            open: (index) => this.opened.emit(index),
            hover: (place) => this.point(place),
            far: (far) => this.far.set(far),
            place: (id) => this.placePicked.emit(id),
            pick: (key) => {
              const poi = this.pois()?.find((p) => p.key === key);
              if (poi) {
                this.picked.emit(poi);
              }
            },
          },
          this.style(),
        );
      } catch (error) {
        // Offline, or a deploy removed the map's chunk
        console.error('The planner map could not be loaded', error);
        this.status.set('failed');
        return;
      }
      if (destroyed) {
        // The page was left while the map was loading
        drawn?.remove();
        return;
      }
      this.handle.set(drawn);
      this.status.set(drawn ? 'ready' : 'unavailable');
    });
    effect(async () => {
      const style = this.style();
      const done = (await this.handle()?.setStyle(style)) ?? true;
      // Of a choice already changed, nothing to say
      if (style === this.style()) {
        this.styleFailed.set(!done);
      }
    });
    effect(() => this.handle()?.show(this.view()));
    effect(() => {
      const segments = this.segments();
      this.handle()?.segments(segments);
    });
    effect(() => {
      const [places, open] = [this.places(), this.place()];
      this.handle()?.places(places, open);
    });
    effect(() => {
      const pois = this.pois();
      if (pois) {
        this.handle()?.pois(pois);
      }
    });
    effect(() => {
      const index = this.position();
      this.handle()?.position(index === null ? null : (this.line()[index] ?? null));
    });
  }

  fit(coordinates: readonly [number, number][], margins = NO_BOXES): void {
    this.handle()?.fit(coordinates, margins);
  }

  uncover(place: Place, margins = NO_BOXES): void {
    this.handle()?.uncover(place, margins);
  }

  centre(place: Place, margins = NO_BOXES, near = false): void {
    this.handle()?.centre(place, margins, near);
  }

  protected locate(place: Place): void {
    this.handle()?.here(place);
    this.sought.emit(place);
  }

  /** Whether fit() reaches a map. */
  readonly ready = this.handle.asReadonly();

  private point(place: Place | null): void {
    // 20 m: on a road done both ways the mark does not jump from one to the other
    const index = place && nearestOnTrack(this.line(), place, 20, this.last);
    if (index !== this.last) {
      this.last = index;
      this.hover.emit(index);
    }
  }
}
