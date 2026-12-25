import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';

// Types only: MapLibre itself is loaded on demand
import type { GeoJSONSource, MapMouseEvent, Marker, Popup } from 'maplibre-gl';

import { CORAL, NAVY, WHITE } from '../../shared/charts/palette';
import { baseSource, loadMapLibre, MAP_GESTURES } from '../../shared/map/maplibre';
import type { TrackRange } from './elevation';

/** A flat map, or the track on the terrain with the camera tilted. */
export type TrackMapMode = '2d' | '3d';

/** A place beside the track, such as a weather station: a numbered button on the map. */
export interface MapPlace {
  id: number;
  number: number;
  /** What it is, for who cannot see the map. */
  label: string;
  at: [number, number];
}

/** The numbered places of a map, and the one whose popover is open. */
export interface MapPlaces {
  places: readonly MapPlace[];
  open: number | null;
  /** What the popover shows: the page keeps it up to date. */
  content: HTMLElement;
  /** A place was pressed, or the map beside them (null). */
  pick: (id: number | null) => void;
}

/** What the page keeps of a drawn map, and what it can change on it afterwards. */
export interface TrackMapHandle {
  /** Switches between the flat map and the terrain. */
  setMode(mode: TrackMapMode): void;
  /** Draws a stretch of the track over it, or removes it (null). */
  highlight(range: TrackRange | null): void;
  /** Marks a point of the track, or removes the mark (null). */
  position(index: number | null): void;
  /** Draws the numbered places and the popover of the open one. */
  places(shown: MapPlaces): void;
  /** Removes the map and frees what it holds. */
  remove(): void;
}

// Map tiles. Each tile server sees which area is displayed.
// AWS Open Data Terrain Tiles (Terrarium encoding): free, no key. Fetched only
// once the 3D view is asked for.
const TERRAIN_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const TERRAIN_MAX_ZOOM = 15;
const TERRAIN_ATTRIBUTION =
  'Terrain: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen and its sources</a>';
/** How far the camera tilts in 3D, in degrees. */
const TERRAIN_PITCH = 60;

/**
 * The map's colours: every route coral, whatever the sport; the stretch chosen
 * on the elevation profile navy on top of it; start white with a navy ring,
 * finish navy with a white ring (the labels tell them apart too).
 */
export const TRACK_COLOURS = {
  route: CORAL,
  stretch: NAVY,
  start: { fill: WHITE, ring: NAVY },
  finish: { fill: NAVY, ring: WHITE },
} as const;
const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const FIT_PADDING = 16;
/** With numbered places: half of one, which is drawn around its point, and some air. */
const PLACES_PADDING = 28;
/** Between the popover and the edges of the map: beside the zoom buttons, above the credit. */
const POPOVER_MARGIN = { top: 8, right: 48, bottom: 28, left: 8 };
/** Zoom for a track of one point, which has no extent to fit. */
const POINT_ZOOM = 15;
/** Pixels around the pointer that still touch the track: a hand is not that steady. */
const HIT = 10;
/** Passages this near, in metres, are the same road: a GPS is off by as much. */
const SAME_ROAD_M = 15;

/** Where the camera goes to show the whole track. */
export type TrackView =
  { bounds: [[number, number], [number, number]] } | { center: [number, number] };

/** The track's extent, or its only point when it has none. */
export function trackView(coordinates: readonly [number, number][]): TrackView {
  const lons = coordinates.map(([lon]) => lon);
  const lats = coordinates.map(([, lat]) => lat);
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  if (west === east && south === north) {
    return { center: [west, south] };
  }
  return {
    bounds: [
      [west, south],
      [east, north],
    ],
  };
}

/** Metres in a degree of latitude. */
const DEGREE_M = 111_320;

/**
 * The index of the track point nearest to a position. Where the track passes
 * the same place more than once, every passage within `slack` metres of the
 * nearest is as good: it stays on the one nearest to `last`, the point shown
 * before, or takes the first. Otherwise the mark would jump between going and
 * coming back along the same road. Null for an empty track.
 */
export function nearestOnTrack(
  coordinates: readonly [number, number][],
  at: readonly [number, number],
  slack: number,
  last: number | null,
): number | null {
  // Flat earth: right for the few metres that matter here
  const east = DEGREE_M * Math.cos((at[1] * Math.PI) / 180);
  const distances = coordinates.map(([lon, lat]) =>
    Math.hypot((lon - at[0]) * east, (lat - at[1]) * DEGREE_M),
  );
  const limit = distances.reduce((a, b) => Math.min(a, b), Infinity) + slack;
  // The nearest point of each passage: a run of points within the limit
  const passages: number[] = [];
  distances.forEach((distance, i) => {
    if (distance > limit) {
      return;
    }
    if (i === 0 || distances[i - 1] > limit) {
      passages.push(i);
    } else if (distance < distances[passages[passages.length - 1]]) {
      passages[passages.length - 1] = i;
    }
  });
  if (last === null) {
    return passages[0] ?? null;
  }
  return passages.reduce<number | null>(
    (best, i) => (best === null || Math.abs(i - last) < Math.abs(best - last) ? i : best),
    null,
  );
}

/**
 * Draws a track on a map. Behind a service so the pages can be tested without
 * a real map (jsdom has no layout nor WebGL), and so the map provider can change in one place.
 */
@Injectable({ providedIn: 'root' })
export class TrackMapRenderer {
  /**
   * Draws the track in the element; null when the browser cannot show the map.
   * `onHover` gets the point of the track under the pointer, null beside it; once per point.
   */
  async render(
    element: HTMLElement,
    coordinates: readonly [number, number][],
    onHover: (index: number | null) => void = () => undefined,
  ): Promise<TrackMapHandle | null> {
    const maplibre = await loadMapLibre();
    let view = trackView(coordinates);
    let padding = FIT_PADDING;
    const ends = {
      type: 'FeatureCollection' as const,
      features: [
        { label: 'Partenza', ...TRACK_COLOURS.start, at: coordinates[0] },
        { label: 'Arrivo', ...TRACK_COLOURS.finish, at: coordinates[coordinates.length - 1] },
      ].map(({ label, fill, ring, at }) => ({
        type: 'Feature' as const,
        properties: { label, color: fill, ring },
        geometry: { type: 'Point' as const, coordinates: [...at] },
      })),
    };
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        ...MAP_GESTURES,
        // Never collapsed to an "i" button: the OpenStreetMap credit stays visible
        attributionControl: { compact: false },
        ...('bounds' in view
          ? { bounds: view.bounds, fitBoundsOptions: { padding: FIT_PADDING } }
          : { center: view.center, zoom: POINT_ZOOM }),
        style: {
          version: 8,
          sources: {
            base: baseSource(),
            route: {
              type: 'geojson',
              data: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: coordinates.map((c) => [...c]) },
              },
            },
            ends: { type: 'geojson', data: ends },
            // Filled by highlight() and position(); empty until then
            stretch: { type: 'geojson', data: EMPTY },
            point: { type: 'geojson', data: EMPTY },
          },
          layers: [
            { id: 'base', type: 'raster', source: 'base' },
            {
              id: 'route',
              type: 'line',
              source: 'route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: { 'line-color': TRACK_COLOURS.route, 'line-width': 4 },
            },
            {
              id: 'stretch',
              type: 'line',
              source: 'stretch',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: { 'line-color': TRACK_COLOURS.stretch, 'line-width': 6, 'line-opacity': 0.9 },
            },
            // Circles rather than markers: no image files to ship
            {
              id: 'ends',
              type: 'circle',
              source: 'ends',
              paint: {
                'circle-radius': 6,
                'circle-color': ['get', 'color'],
                'circle-stroke-color': ['get', 'ring'],
                'circle-stroke-width': 2,
              },
            },
            {
              id: 'point',
              type: 'circle',
              source: 'point',
              paint: {
                'circle-radius': 5,
                'circle-color': WHITE,
                'circle-stroke-color': NAVY,
                'circle-stroke-width': 2,
              },
            },
          ],
        },
      });
    } catch (error) {
      // No WebGL in this browser: MapLibre cannot create its context
      console.error('The track map cannot be created', error);
      return null;
    }
    // A tooltip on the start and finish circles
    const tooltip = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    map.on('mouseenter', 'ends', (event) => {
      const feature = event.features?.[0];
      if (feature?.geometry.type !== 'Point') {
        return;
      }
      map.getCanvas().style.cursor = 'default';
      tooltip
        .setLngLat(feature.geometry.coordinates as [number, number])
        .setText(String(feature.properties['label']))
        .addTo(map);
    });
    map.on('mouseleave', 'ends', () => tooltip.remove());
    // Zoom buttons and a compass, which also brings a rotated map back to north
    map.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');

    // Which point of the track is under the pointer
    let hovered: number | null = null;
    const hover = (index: number | null) => {
      if (index !== hovered) {
        hovered = index;
        onHover(index);
      }
    };
    const follow = ({ point: { x, y }, lngLat }: MapMouseEvent) => {
      const near: [[number, number], [number, number]] = [
        [x - HIT, y - HIT],
        [x + HIT, y + HIT],
      ];
      if (!loaded || map.queryRenderedFeatures(near, { layers: ['route'] }).length === 0) {
        hover(null);
        return;
      }
      // Zoomed out, a few pixels are more than the width of a road
      const pixel = lngLat.distanceTo(map.unproject([x + 1, y]));
      const slack = Math.max(SAME_ROAD_M, pixel * 3);
      hover(nearestOnTrack(coordinates, [lngLat.lng, lngLat.lat], slack, hovered));
    };
    map.on('mousemove', follow);
    // A finger does not hover: a tap on the track marks the point, one beside it clears it
    map.on('click', follow);
    map.on('mouseout', () => hover(null));

    // The stretch and the point: what was asked last, applied once the map has
    // loaded (setData needs the sources); the camera keeps the user's view.
    // A flag rather than isStyleLoaded(), which is false while tiles load.
    type Data = Parameters<GeoJSONSource['setData']>[0];
    let loaded = false;
    let stretch: Data = EMPTY;
    let point: Data = EMPTY;
    const apply = () => {
      if (!loaded) {
        return;
      }
      (map.getSource('stretch') as GeoJSONSource | undefined)?.setData(stretch);
      (map.getSource('point') as GeoJSONSource | undefined)?.setData(point);
    };

    // 2D or 3D: the last mode asked, applied once the map has loaded
    let mode: TrackMapMode = '2d';
    // The whole track in view, flat or tilted, north up
    const showWholeTrack = (pitch: number) =>
      'bounds' in view
        ? map.fitBounds(view.bounds, { padding, pitch, bearing: 0 })
        : map.easeTo({ center: view.center, zoom: POINT_ZOOM, pitch, bearing: 0 });
    const applyMode = () => {
      if (!loaded) {
        return;
      }
      if (mode === '3d') {
        if (!map.getSource('terrain')) {
          // Added on the first switch only, so the flat map fetches no elevation
          // tile. Two sources, as MapLibre recommends: terrain and hillshade
          // read the same tiles at different resolutions.
          const dem = {
            type: 'raster-dem' as const,
            tiles: [TERRAIN_TILES],
            tileSize: 256,
            encoding: 'terrarium' as const,
            maxzoom: TERRAIN_MAX_ZOOM,
            attribution: TERRAIN_ATTRIBUTION,
          };
          map.addSource('terrain', dem);
          map.addSource('hillshade', dem);
          map.addLayer(
            {
              id: 'hillshade',
              type: 'hillshade',
              source: 'hillshade',
              paint: { 'hillshade-exaggeration': 0.4 },
            },
            'route',
          );
        }
        map.setLayoutProperty('hillshade', 'visibility', 'visible');
        map.setTerrain({ source: 'terrain', exaggeration: 1 });
        showWholeTrack(TERRAIN_PITCH);
      } else if (map.getSource('terrain')) {
        map.setTerrain(null);
        map.setLayoutProperty('hillshade', 'visibility', 'none');
        showWholeTrack(0);
      }
    };

    // The numbered places: buttons, for the keyboard too
    let moved = false;
    map.on('movestart', (event) => {
      // Moved by hand, not by this code
      moved ||= 'originalEvent' in event && event.originalEvent !== undefined;
    });
    const markers = new Map<number, { marker: Marker; button: HTMLButtonElement }>();
    let drawn: readonly MapPlace[] = [];
    let popover: { id: number; popup: Popup } | null = null;
    let pick: MapPlaces['pick'] = () => undefined;
    map.on('click', () => pick(null));

    const drawPlaces = (places: readonly MapPlace[]) => {
      if (JSON.stringify(places) === JSON.stringify(drawn)) {
        // Asked again with the same answer: the map stays as the person left it
        return;
      }
      drawn = places;
      markers.forEach(({ marker }) => marker.remove());
      markers.clear();
      for (const place of places) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className =
          'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-navy text-sm font-bold text-white shadow-md aria-expanded:border-navy aria-expanded:bg-white aria-expanded:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral';
        button.textContent = String(place.number);
        button.setAttribute('aria-label', place.label);
        button.setAttribute('aria-expanded', 'false');
        button.addEventListener('click', (event) => {
          // Not a click on the map under it
          event.stopPropagation();
          pick(popover?.id === place.id ? null : place.id);
        });
        const marker = new maplibre.Marker({ element: button }).setLngLat(place.at).addTo(map);
        markers.set(place.id, { marker, button });
      }
      view = trackView([...coordinates, ...places.map((place) => place.at)]);
      padding = places.length > 0 ? PLACES_PADDING : FIT_PADDING;
      if (!moved) {
        showWholeTrack(mode === '3d' ? TERRAIN_PITCH : 0);
      }
    };

    /** Moves the map as little as needed for the whole popover to be seen. */
    const showPopover = (popup: Popup) => {
      const box = popup.getElement().getBoundingClientRect();
      const frame = map.getContainer().getBoundingClientRect();
      const over = (before: number, after: number) => (before < 0 ? before : Math.max(0, after));
      const { top, right, bottom, left } = POPOVER_MARGIN;
      const x = over(box.left - frame.left - left, box.right - frame.right + right);
      const y = over(box.top - frame.top - top, box.bottom - frame.bottom + bottom);
      if (x !== 0 || y !== 0) {
        map.panBy([x, y]);
      }
    };

    const drawPopover = (id: number | null, content: HTMLElement) => {
      const place = drawn.find((p) => p.id === id);
      if (popover?.id === place?.id) {
        return;
      }
      const last = popover;
      popover = null;
      if (last) {
        // What had it can be gone already, with what the popover showed
        const { activeElement } = document;
        const hadFocus = activeElement === document.body || content.contains(activeElement);
        last.popup.remove();
        const button = markers.get(last.id)?.button;
        button?.setAttribute('aria-expanded', 'false');
        if (hadFocus && !place) {
          button?.focus({ preventScroll: true });
        }
      }
      if (place) {
        const popup = new maplibre.Popup({
          // Over the zoom buttons, when the map is moved under it
          className: 'z-3',
          closeButton: false,
          closeOnClick: false,
          focusAfterOpen: false,
          maxWidth: 'none',
          offset: 18,
        })
          .setLngLat(place.at)
          .setDOMContent(content)
          .addTo(map);
        popover = { id: place.id, popup };
        markers.get(place.id)?.button.setAttribute('aria-expanded', 'true');
        content.focus({ preventScroll: true });
        showPopover(popup);
      }
    };

    map.on('load', () => {
      loaded = true;
      apply();
      applyMode();
    });
    return {
      highlight: (range) => {
        stretch = range
          ? {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: coordinates.slice(range.from, range.to + 1).map((c) => [...c]),
              },
            }
          : EMPTY;
        apply();
      },
      position: (index) => {
        const at = index === null ? undefined : coordinates[index];
        point = at
          ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [...at] } }
          : EMPTY;
        apply();
      },
      setMode: (next) => {
        mode = next;
        applyMode();
      },
      places: (shown) => {
        pick = shown.pick;
        drawPlaces(shown.places);
        drawPopover(shown.open, shown.content);
      },
      remove: () => map.remove(),
    };
  }
}

/** The map of one track, with an optional stretch and point drawn over it. */
@Component({
  selector: 'app-track-map',
  host: { '(keydown.escape)': 'place.set(null)' },
  template: `<div class="relative h-96 w-full overflow-hidden rounded-2xl border border-hairline">
    <!-- With buttons in it, it is not a picture any more -->
    <div
      #map
      class="h-full w-full"
      [attr.role]="places().length > 0 ? 'region' : 'img'"
      aria-label="Mappa del percorso"
    ></div>
    <!-- The renderer moves the inner one into the popover -->
    <div class="hidden">
      <div
        #popover
        tabindex="-1"
        role="group"
        [attr.aria-label]="placeLabel()"
        class="relative max-h-72 w-60 overflow-y-auto font-sans text-sm text-navy outline-none"
      >
        <ng-content />
        <button
          type="button"
          aria-label="Chiudi"
          class="absolute top-0 right-0 flex h-8 w-8 items-center justify-center rounded-lg hover:bg-pearl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
          (click)="place.set(null)"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
            <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" />
          </svg>
        </button>
      </div>
    </div>
    @if (status() === 'ready') {
      <button
        type="button"
        aria-label="Vista 3D"
        class="absolute top-2 left-2 rounded-full px-3 py-1.5 text-sm font-semibold shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        [class]="mode() === '3d' ? 'bg-navy text-white' : 'bg-white text-navy hover:bg-pearl'"
        [attr.aria-pressed]="mode() === '3d'"
        (click)="toggleMode()"
      >
        3D
      </button>
    }
    @if (status() === 'failed') {
      <p
        class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted"
      >
        Non è stato possibile caricare la mappa.
      </p>
    } @else if (status() === 'unavailable') {
      <p
        class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted"
      >
        Il browser non riesce a mostrare la mappa (WebGL non disponibile).
      </p>
    }
  </div>`,
})
export class TrackMap {
  readonly coordinates = input.required<[number, number][]>();
  /** A stretch of the track to draw over it, as track indexes. */
  readonly highlight = input<TrackRange | null>(null);
  /** A point of the track to mark, as a track index. */
  readonly position = input<number | null>(null);
  /** Numbered places beside the track, such as the weather stations. */
  readonly places = input<readonly MapPlace[]>([]);
  /** The place whose popover is open; what it shows is this component's content. */
  readonly place = model<number | null>(null);
  protected readonly placeLabel = computed(
    () => this.places().find((p) => p.id === this.place())?.label,
  );
  /** The point of the track under the pointer, as a track index; null beside it. */
  readonly hover = output<number | null>();
  /** Whether the map is still coming, drawn, impossible in this browser, or failed to load. */
  readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  /** Flat map or terrain; flat at first, so no elevation tile is fetched until asked. */
  readonly mode = signal<TrackMapMode>('2d');

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly popover = viewChild.required<ElementRef<HTMLElement>>('popover');
  private readonly renderer = inject(TrackMapRenderer);

  private handle: TrackMapHandle | null = null;
  private hasPlaces = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    let destroyed = false;
    destroyRef.onDestroy(() => {
      destroyed = true;
      this.handle?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      let drawn: TrackMapHandle | null;
      try {
        drawn = await this.renderer.render(
          this.element().nativeElement,
          this.coordinates(),
          (index) => this.hover.emit(index),
        );
      } catch (error) {
        // Offline, or a deploy removed the map's chunk
        console.error('The track map could not be loaded', error);
        if (!destroyed) {
          this.status.set('failed');
        }
        return;
      }
      if (destroyed) {
        // The page was left while the map was loading
        drawn?.remove();
        return;
      }
      this.handle = drawn;
      this.status.set(drawn ? 'ready' : 'unavailable');
      // What was asked while the map was loading
      drawn?.highlight(this.highlight());
      drawn?.position(this.position());
    });
    effect(() => {
      const range = this.highlight();
      this.handle?.highlight(range);
    });
    effect(() => {
      const index = this.position();
      this.handle?.position(index);
    });
    // After the render: the popover is placed by the size of what it shows
    afterRenderEffect(() => {
      const [places, open] = [this.places(), this.place()];
      if (this.status() === 'ready') {
        this.drawPlaces(places, open);
      }
    });
  }

  private drawPlaces(places: readonly MapPlace[], open: number | null): void {
    if (places.length === 0 && !this.hasPlaces) {
      return;
    }
    this.hasPlaces = true;
    this.handle?.places({
      places,
      open,
      content: this.popover().nativeElement,
      pick: (id) => this.place.set(id),
    });
  }

  /** Flat map to terrain and back. */
  protected toggleMode(): void {
    const mode = this.mode() === '3d' ? '2d' : '3d';
    this.mode.set(mode);
    this.handle?.setMode(mode);
  }
}
