import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injectable,
  input,
  signal,
  viewChild,
} from '@angular/core';

/** What the page keeps of a drawn map. */
export interface TrackMapHandle {
  /** Removes the map and frees what it holds. */
  remove(): void;
}

// Map tiles. Each tile server sees which area is displayed.
// OpenStreetMap's raster tiles: free for light use, with the attribution shown.
const BASE_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const BASE_MAX_ZOOM = 19;
const BASE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/**
 * MapLibre runs a web worker from its own file, which it looks for next to its
 * module: once bundled it is not there. Its code comes into the map's lazy chunk
 * as text and runs from a Blob, which needs no server MIME type for .mjs files
 * and changes with the bundle's hash, so no stale worker survives an upgrade.
 */
let workerUrl: string | undefined;
async function maplibreWorkerUrl(): Promise<string> {
  if (!workerUrl) {
    const { default: source } = await import('maplibre-gl/dist/maplibre-gl-worker.mjs', {
      with: { loader: 'text' },
    });
    workerUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  }
  return workerUrl;
}

const ROUTE_COLOR = '#4f46e5';
const START_COLOR = '#16a34a';
const FINISH_COLOR = '#dc2626';
const FIT_PADDING = 16;
/** Zoom for a track of one point, which has no extent to fit. */
const POINT_ZOOM = 15;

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

/**
 * Draws a track on a map. Behind a service so the pages can be tested without
 * a real map (jsdom has no layout nor WebGL), and so the map provider can change in one place.
 */
@Injectable({ providedIn: 'root' })
export class TrackMapRenderer {
  /** Draws the track in the element; null when the browser cannot show the map. */
  async render(
    element: HTMLElement,
    coordinates: readonly [number, number][],
  ): Promise<TrackMapHandle | null> {
    // MapLibre is loaded only when a map is shown, so other pages stay light
    const [maplibre, worker] = await Promise.all([import('maplibre-gl'), maplibreWorkerUrl()]);
    maplibre.setWorkerUrl(worker);
    const view = trackView(coordinates);
    const ends = {
      type: 'FeatureCollection' as const,
      features: [
        { label: 'Partenza', color: START_COLOR, at: coordinates[0] },
        { label: 'Arrivo', color: FINISH_COLOR, at: coordinates[coordinates.length - 1] },
      ].map(({ label, color, at }) => ({
        type: 'Feature' as const,
        properties: { label, color },
        geometry: { type: 'Point' as const, coordinates: [...at] },
      })),
    };
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        scrollZoom: false,
        // Never collapsed to an "i" button: the OpenStreetMap credit stays visible
        attributionControl: { compact: false },
        ...('bounds' in view
          ? { bounds: view.bounds, fitBoundsOptions: { padding: FIT_PADDING } }
          : { center: view.center, zoom: POINT_ZOOM }),
        style: {
          version: 8,
          sources: {
            base: {
              type: 'raster',
              tiles: [BASE_TILES],
              tileSize: 256,
              maxzoom: BASE_MAX_ZOOM,
              attribution: BASE_ATTRIBUTION,
            },
            route: {
              type: 'geojson',
              data: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: coordinates.map((c) => [...c]) },
              },
            },
            ends: { type: 'geojson', data: ends },
          },
          layers: [
            { id: 'base', type: 'raster', source: 'base' },
            {
              id: 'route',
              type: 'line',
              source: 'route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: { 'line-color': ROUTE_COLOR, 'line-width': 4 },
            },
            // Circles rather than markers: no image files to ship
            {
              id: 'ends',
              type: 'circle',
              source: 'ends',
              paint: {
                'circle-radius': 6,
                'circle-color': ['get', 'color'],
                'circle-stroke-color': '#ffffff',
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
    return { remove: () => map.remove() };
  }
}

/** The map of one track. */
@Component({
  selector: 'app-track-map',
  template: `<div class="relative h-96 w-full overflow-hidden rounded-md border border-slate-200">
    <div #map class="h-full w-full" role="img" aria-label="Mappa del percorso"></div>
    @if (status() === 'failed') {
      <p
        class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-slate-600"
      >
        Non è stato possibile caricare la mappa.
      </p>
    } @else if (status() === 'unavailable') {
      <p
        class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-slate-600"
      >
        Il browser non riesce a mostrare la mappa (WebGL non disponibile).
      </p>
    }
  </div>`,
})
export class TrackMap {
  readonly coordinates = input.required<[number, number][]>();
  /** Whether the map is still coming, drawn, impossible in this browser, or failed to load. */
  readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(TrackMapRenderer);

  constructor() {
    const destroyRef = inject(DestroyRef);
    let handle: TrackMapHandle | null = null;
    let destroyed = false;
    destroyRef.onDestroy(() => {
      destroyed = true;
      handle?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      let drawn: TrackMapHandle | null;
      try {
        drawn = await this.renderer.render(this.element().nativeElement, this.coordinates());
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
      handle = drawn;
      this.status.set(drawn ? 'ready' : 'unavailable');
    });
  }
}
