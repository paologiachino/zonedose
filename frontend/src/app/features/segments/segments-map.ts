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
import type { GeoJSONSource, LayerSpecification, Marker } from 'maplibre-gl';

import { CORAL, NAVY, WHITE } from '../../shared/charts/palette';
import { NAME_LINK } from '../../shared/ui/ui-classes';
import { MapButtons } from '../../shared/map/map-buttons';
import {
  firstBase,
  MapStyleChoice,
  MapStyleId,
  overBase,
  styleSwitcher,
} from '../../shared/map/map-styles';
import { loadMapLibre, mapGestures } from '../../shared/map/maplibre';
import { trackView } from '../activities/track-map';
import { HomeButton } from '../poi/home-button';
import { SEGMENT_SPORT_LABELS } from './segments.format';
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
  /** Changes the map under the segments; false when that style cannot be had. */
  setStyle(id: MapStyleId): Promise<boolean>;
  /** Brings one of them into view. */
  center(id: number): void;
  /** Moves the map onto a place, near enough to see it well. */
  goTo(at: readonly [number, number]): void;
  /** Makes one stand out, or none (null). */
  select(id: number | null): void;
  /** Removes the map and frees what it holds. */
  remove(): void;
}

const FIT_PADDING = { top: 40, right: 60, bottom: 40, left: 40 };
/** Around the one brought into view: clear of the buttons above and of its card below. */
const CENTER_PADDING = { top: 60, right: 56, bottom: 150, left: 40 };
const CENTER_MAX_ZOOM = 15;
/** The closest the map goes by itself: one short segment does not fill it. */
const FIT_MAX_ZOOM = 14;
/** Zoom at least this much on a place. */
const NEAR_ZOOM = 14;
/** Up to this zoom near segments are one circle with their number; closer, each line can be told apart. */
const CLUSTER_MAX_ZOOM = 11;
/** How near, in pixels. */
const CLUSTER_RADIUS = 45;
/** Pixels around a click that still hit a line: a finger is not a needle. */
const HIT = 8;
const LINES = ['segments', 'proposals', 'starts'];

/** Round ends and joins for the lines. */
const ROUND = { 'line-join': 'round', 'line-cap': 'round' } as const;

/**
 * The map's own layers, on top of the base: every segment coral whatever its
 * sport, proposals dashed, the selected one navy on top, each start white with
 * a navy ring.
 */
export function segmentsMapLayers(): LayerSpecification[] {
  return [
    {
      // White under the lines: they stay readable over roads and woods
      id: 'outline',
      type: 'line',
      source: 'lines',
      layout: ROUND,
      paint: { 'line-color': WHITE, 'line-width': 7 },
    },
    {
      id: 'segments',
      type: 'line',
      source: 'lines',
      filter: ['!', ['get', 'proposed']],
      layout: ROUND,
      paint: { 'line-color': CORAL, 'line-width': 4 },
    },
    {
      id: 'proposals',
      type: 'line',
      source: 'lines',
      filter: ['get', 'proposed'],
      paint: { 'line-color': CORAL, 'line-width': 4, 'line-dasharray': [1.5, 1] },
    },
    {
      id: 'selected',
      type: 'line',
      source: 'lines',
      filter: ['==', ['get', 'id'], -1],
      layout: ROUND,
      paint: { 'line-color': NAVY, 'line-width': 5 },
    },
    {
      // Where each one starts: from here it goes to the other end
      id: 'starts',
      type: 'circle',
      source: 'starts',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': 6,
        'circle-color': WHITE,
        'circle-stroke-color': NAVY,
        'circle-stroke-width': 2.5,
      },
    },
  ];
}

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
    style: MapStyleId = 'standard',
  ): Promise<SegmentsMapHandle | null> {
    const [maplibre, first] = await Promise.all([loadMapLibre(), firstBase(style)]);
    type Data = Extract<Parameters<GeoJSONSource['setData']>[0], object>;
    const empty: Data = { type: 'FeatureCollection', features: [] };
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        ...mapGestures(),
        attributionControl: { compact: false },
        style: overBase(first.base, {
          sources: {
            lines: { type: 'geojson', data: empty },
            starts: {
              type: 'geojson',
              data: empty,
              cluster: true,
              clusterMaxZoom: CLUSTER_MAX_ZOOM,
              clusterRadius: CLUSTER_RADIUS,
            },
          },
          layers: segmentsMapLayers(),
        }),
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
      const properties = (s: MapSegment) => ({ id: s.id, proposed: s.proposed });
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
      setStyle: styleSwitcher(map, first.id),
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
      center: (id) => {
        const segment = segments.find((s) => s.id === id);
        if (!segment) {
          return;
        }
        const view = trackView(segment.coordinates);
        map.fitBounds('bounds' in view ? view.bounds : [view.center, view.center], {
          padding: CENTER_PADDING,
          maxZoom: CENTER_MAX_ZOOM,
        });
      },
      goTo: (at) => map.easeTo({ center: [...at], zoom: Math.max(map.getZoom(), NEAR_ZOOM) }),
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

/** The segments of the page on one map, all in coral; a click on one says which it is. */
@Component({
  selector: 'app-segments-map',
  imports: [HomeButton, MapButtons, RouterLink],
  template: `
    <div class="relative h-96 w-full overflow-hidden rounded-2xl border border-hairline">
      <div #map class="h-full w-full" role="region" aria-label="Mappa dei segmenti"></div>
      @if (status() === 'ready') {
        <app-map-buttons [failed]="styleFailed()">
          <app-home-button (pressed)="goTo($event)" />
        </app-map-buttons>
      }
      @if (selected(); as s) {
        <div
          class="absolute bottom-16 left-2 flex max-w-[calc(100%-1rem)] items-start gap-3 rounded-xl bg-white p-3 shadow-raised"
        >
          <div class="min-w-0">
            <a [routerLink]="['/segments', s.id]" class="{{ nameLink }} wrap-anywhere">{{
              s.name
            }}</a>
            <p class="text-sm text-muted">
              {{ labels[s.sport] }}{{ s.proposed ? ' · proposta' : '' }} · {{ s.detail }}
            </p>
          </div>
          <button
            type="button"
            aria-label="Chiudi"
            class="-mt-1 px-1 text-lg leading-none text-muted hover:text-navy"
            (click)="picked.set(null)"
          >
            ×
          </button>
        </div>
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
    @if (hasProposals()) {
      <ul
        aria-label="Legenda"
        class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted"
      >
        <li class="flex items-center gap-1.5">
          <span class="h-1 w-5 rounded-full bg-coral"></span>Segmento
        </li>
        <li class="flex items-center gap-1.5">
          <span class="w-5 border-t-4 border-dashed border-coral"></span>Proposta
        </li>
      </ul>
    }
  `,
})
export class SegmentsMap {
  readonly segments = input.required<readonly MapSegment[]>();

  protected readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  /** The style chosen could not be loaded: the map is still the one before. */
  protected readonly styleFailed = signal(false);
  protected readonly labels = SEGMENT_SPORT_LABELS;
  protected readonly nameLink = NAME_LINK;
  protected readonly hasProposals = computed(() => this.segments().some((s) => s.proposed));

  protected readonly picked = signal<number | null>(null);
  /** The one picked, while it is still on the map. */
  protected readonly selected = computed(
    () => this.segments().find((s) => s.id === this.picked()) ?? null,
  );

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(SegmentsMapRenderer);
  private readonly style = inject(MapStyleChoice).chosen;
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
        drawn = await this.renderer.render(
          this.element().nativeElement,
          (id) => this.picked.set(id),
          this.style(),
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
    effect(async () => {
      const style = this.style();
      const done = (await this.handle()?.setStyle(style)) ?? true;
      // Of a choice already changed, nothing to say
      if (style === this.style()) {
        this.styleFailed.set(!done);
      }
    });
    effect(() => this.handle()?.show(this.segments()));
    effect(() => this.handle()?.select(this.selected()?.id ?? null));
  }

  protected goTo(at: readonly [number, number]): void {
    this.handle()?.goTo(at);
  }

  /** Picks one, as a click on it does, and brings it into view, with the map. */
  center(id: number): void {
    this.picked.set(id);
    this.handle()?.center(id);
    // Optional call: jsdom has no scrollIntoView
    this.element().nativeElement.scrollIntoView?.({ block: 'center' });
  }
}
