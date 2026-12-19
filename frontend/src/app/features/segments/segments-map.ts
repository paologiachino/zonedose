import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';

// Types only: MapLibre itself is loaded on demand
import type { GeoJSONSource, Marker } from 'maplibre-gl';

import { NAVY } from '../../shared/charts/palette';
import { baseSource, loadMapLibre } from '../../shared/map/maplibre';
import { trackView } from '../activities/track-map';
import { SEGMENT_SPORT_COLORS, SEGMENT_SPORT_LABELS, SEGMENT_SPORTS } from './segments.format';
import type { SegmentSport } from './segments.service';

/** A segment as the map draws and describes it. */
export interface MapSegment {
  id: number;
  sport: SegmentSport;
  proposed: boolean;
  name: string;
  /** Its figures, in one line. */
  detail: string;
  coordinates: [number, number][];
}

/** What the page can change on a drawn map. */
export interface SegmentsMapHandle {
  /** Draws these segments instead of the previous ones, and brings them all into view. */
  show(segments: readonly MapSegment[]): void;
  /** Makes one stand out, or none (null). */
  select(id: number | null): void;
  /** Removes the map and frees what it holds. */
  remove(): void;
}

const FIT_PADDING = 40;
/** The closest the map goes by itself: one short segment does not fill it. */
const FIT_MAX_ZOOM = 14;
/** Up to this zoom near segments are one circle with their number; closer, each line can be told apart. */
const CLUSTER_MAX_ZOOM = 11;
/** How near, in pixels. */
const CLUSTER_RADIUS = 45;
/** Pixels around a click that still hit a line: a finger is not a needle. */
const HIT = 8;
const LINES = ['segments', 'proposals', 'starts'];

/**
 * Draws many segments on one map. Behind a service, as TrackMapRenderer is,
 * so the page can be tested without a real map.
 */
@Injectable({ providedIn: 'root' })
export class SegmentsMapRenderer {
  /** An empty map in the element; null when the browser cannot show it. `onPick` gets null for a click beside every line. */
  async render(
    element: HTMLElement,
    onPick: (id: number | null) => void,
  ): Promise<SegmentsMapHandle | null> {
    const maplibre = await loadMapLibre();
    type Data = Extract<Parameters<GeoJSONSource['setData']>[0], object>;
    const empty: Data = { type: 'FeatureCollection', features: [] };
    const round = { 'line-join': 'round' as const, 'line-cap': 'round' as const };
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        scrollZoom: false,
        attributionControl: { compact: false },
        style: {
          version: 8,
          sources: {
            base: baseSource(),
            lines: { type: 'geojson', data: empty },
            starts: {
              type: 'geojson',
              data: empty,
              cluster: true,
              clusterMaxZoom: CLUSTER_MAX_ZOOM,
              clusterRadius: CLUSTER_RADIUS,
            },
          },
          layers: [
            { id: 'base', type: 'raster', source: 'base' },
            {
              id: 'selected',
              type: 'line',
              source: 'lines',
              filter: ['==', ['get', 'id'], -1],
              layout: round,
              paint: { 'line-color': NAVY, 'line-width': 12, 'line-opacity': 0.45 },
            },
            {
              // White under the colours: they stay readable over roads and woods
              id: 'outline',
              type: 'line',
              source: 'lines',
              layout: round,
              paint: { 'line-color': '#ffffff', 'line-width': 7 },
            },
            {
              id: 'segments',
              type: 'line',
              source: 'lines',
              filter: ['!', ['get', 'proposed']],
              layout: round,
              paint: { 'line-color': ['get', 'color'], 'line-width': 4 },
            },
            {
              id: 'proposals',
              type: 'line',
              source: 'lines',
              filter: ['get', 'proposed'],
              paint: {
                'line-color': ['get', 'color'],
                'line-width': 4,
                'line-dasharray': [1.5, 1],
              },
            },
            {
              // Where each one starts: from here it goes to the other end
              id: 'starts',
              type: 'circle',
              source: 'starts',
              filter: ['!', ['has', 'point_count']],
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
      console.error('The segments map cannot be created', error);
      return null;
    }
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');

    const at = (point: { x: number; y: number }) => {
      const [feature] = map.queryRenderedFeatures(
        [
          [point.x - HIT, point.y - HIT],
          [point.x + HIT, point.y + HIT],
        ],
        { layers: LINES },
      );
      return feature ? Number(feature.properties['id']) : null;
    };

    // The circles with the numbers are HTML: text drawn by MapLibre would need
    // fonts from one more server, and these are buttons for the keyboard too
    const clusters = new Map<number, Marker>();
    const drawClusters = () => {
      const seen = new Set<number>();
      for (const feature of map.querySourceFeatures('starts', { filter: ['has', 'point_count'] })) {
        const id = Number(feature.properties['cluster_id']);
        if (seen.has(id) || feature.geometry.type !== 'Point') {
          // The same one comes once for each tile it is near
          continue;
        }
        seen.add(id);
        if (clusters.has(id)) {
          continue;
        }
        const center = feature.geometry.coordinates as [number, number];
        const count = Number(feature.properties['point_count']);
        const button = document.createElement('button');
        button.type = 'button';
        button.className =
          'flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-navy text-sm font-semibold text-white shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral';
        button.textContent = String(count);
        button.setAttribute('aria-label', `${count} segmenti in questa zona: ingrandisci`);
        button.addEventListener('click', async (event) => {
          // Not a click on the map under it
          event.stopPropagation();
          const zoom = await (map.getSource('starts') as GeoJSONSource).getClusterExpansionZoom(id);
          map.easeTo({ center, zoom });
        });
        clusters.set(id, new maplibre.Marker({ element: button }).setLngLat(center).addTo(map));
      }
      for (const [id, marker] of clusters) {
        if (!seen.has(id)) {
          marker.remove();
          clusters.delete(id);
        }
      }
    };

    let loaded = false;
    let segments: readonly MapSegment[] = [];
    const draw = () => {
      if (!loaded) {
        return;
      }
      const properties = (s: MapSegment) => ({
        id: s.id,
        proposed: s.proposed,
        color: SEGMENT_SPORT_COLORS[s.sport],
      });
      (map.getSource('lines') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: segments.map((s) => ({
          type: 'Feature',
          properties: properties(s),
          geometry: { type: 'LineString', coordinates: s.coordinates },
        })),
      });
      // Ids of the old circles may come back for other segments
      clusters.forEach((marker) => marker.remove());
      clusters.clear();
      (map.getSource('starts') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: segments.map((s) => ({
          type: 'Feature',
          properties: properties(s),
          geometry: { type: 'Point', coordinates: s.coordinates[0] },
        })),
      });
    };
    map.on('load', () => {
      loaded = true;
      draw();
    });
    map.on('render', () => {
      if (loaded && map.isSourceLoaded('starts')) {
        drawClusters();
      }
    });
    map.on('click', (event) => onPick(at(event.point)));
    map.on('mousemove', (event) => {
      map.getCanvas().style.cursor = loaded && at(event.point) !== null ? 'pointer' : '';
    });

    return {
      show: (next) => {
        segments = next;
        draw();
        const all = segments.flatMap((s) => s.coordinates);
        if (all.length === 0) {
          return;
        }
        const view = trackView(all);
        if ('bounds' in view) {
          map.fitBounds(view.bounds, {
            padding: FIT_PADDING,
            maxZoom: FIT_MAX_ZOOM,
            animate: false,
          });
        } else {
          map.jumpTo({ center: view.center, zoom: FIT_MAX_ZOOM });
        }
      },
      select: (id) => {
        const apply = () => map.setFilter('selected', ['==', ['get', 'id'], id ?? -1]);
        if (loaded) {
          apply();
        } else {
          map.once('load', apply);
        }
      },
      remove: () => map.remove(),
    };
  }
}

/** The segments of the page on one map, coloured by sport; a click on one says which it is. */
@Component({
  selector: 'app-segments-map',
  imports: [RouterLink],
  template: `
    <div class="relative h-96 w-full overflow-hidden rounded-md border border-slate-200">
      <div #map class="h-full w-full" role="region" aria-label="Mappa dei segmenti"></div>
      @if (selected(); as s) {
        <div
          class="absolute bottom-8 left-2 flex max-w-[calc(100%-1rem)] items-start gap-3 rounded-md bg-white p-3 shadow-md"
        >
          <div class="min-w-0">
            <a
              [routerLink]="['/segments', s.id]"
              class="font-medium wrap-anywhere text-indigo-700 hover:underline"
              >{{ s.name }}</a
            >
            <p class="text-sm text-slate-600">
              {{ labels[s.sport] }}{{ s.proposed ? ' · proposta' : '' }} · {{ s.detail }}
            </p>
          </div>
          <button
            type="button"
            aria-label="Chiudi"
            class="-mt-1 px-1 text-lg leading-none text-slate-500 hover:text-slate-800"
            (click)="picked.set(null)"
          >
            ×
          </button>
        </div>
      }
      @if (status() === 'failed' || status() === 'unavailable') {
        <p
          class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-slate-600"
        >
          {{
            status() === 'failed'
              ? 'Non è stato possibile caricare la mappa.'
              : 'Il browser non riesce a mostrare la mappa (WebGL non disponibile).'
          }}
        </p>
      }
    </div>
    <ul
      aria-label="Legenda"
      class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600"
    >
      @for (sport of sports(); track sport) {
        <li class="flex items-center gap-1.5">
          <span class="h-1 w-5 rounded-full" [style.background-color]="colors[sport]"></span
          >{{ labels[sport] }}
        </li>
      }
      @if (hasProposals()) {
        <li class="flex items-center gap-1.5">
          <span class="w-5 border-t-4 border-dashed border-slate-500"></span>Proposta
        </li>
      }
    </ul>
  `,
})
export class SegmentsMap {
  readonly segments = input.required<readonly MapSegment[]>();

  protected readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  protected readonly labels = SEGMENT_SPORT_LABELS;
  protected readonly colors = SEGMENT_SPORT_COLORS;

  /** The sports on the map, always in the same order. */
  protected readonly sports = computed(() =>
    SEGMENT_SPORTS.filter((sport) => this.segments().some((s) => s.sport === sport)),
  );
  protected readonly hasProposals = computed(() => this.segments().some((s) => s.proposed));

  protected readonly picked = signal<number | null>(null);
  /** The one picked, while it is still on the map. */
  protected readonly selected = computed(
    () => this.segments().find((s) => s.id === this.picked()) ?? null,
  );

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(SegmentsMapRenderer);
  private readonly handle = signal<SegmentsMapHandle | null>(null);

  constructor() {
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      this.handle()?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      let drawn: SegmentsMapHandle | null;
      try {
        drawn = await this.renderer.render(this.element().nativeElement, (id) =>
          this.picked.set(id),
        );
      } catch (error) {
        // Offline, or a deploy removed the map's chunk
        console.error('The segments map could not be loaded', error);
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
    effect(() => this.handle()?.show(this.segments()));
    effect(() => this.handle()?.select(this.selected()?.id ?? null));
  }
}
