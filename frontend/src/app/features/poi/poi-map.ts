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

import { MapButtons } from '../../shared/map/map-buttons';
import {
  firstBase,
  MapStyleChoice,
  MapStyleId,
  overBase,
  styleSwitcher,
} from '../../shared/map/map-styles';
import { AOSTA_VALLEY, loadMapLibre, mapGestures } from '../../shared/map/maplibre';
import { TERRAIN_ATTRIBUTION } from '../../shared/map/terrain-tiles';
import { trackView } from '../activities/track-map';
import { LayersPanel } from '../layers/layers-panel';
import type { MapPlace, PlaceId } from '../layers/map-signs';
import { installPlaces } from '../layers/place-markers';
import { HomeButton } from './home-button';
import { installPoiLayer, NAME_OFFSET } from './poi-layer';
import type { MapPoi } from './poi.store';
import { touchedSign } from './touched-sign';

/** Longitude and latitude. */
export type Place = readonly [number, number];

export interface PoiMapEvents {
  /** A point of interest was pressed, by its key. */
  pick(key: string): void;
  /** The map was pressed where there is none. */
  touch(place: Place): void;
  /** A weather station or a webcam was pressed. */
  place(id: PlaceId): void;
  /** Whether the map is too far for them to be on it. */
  far(far: boolean): void;
}

export interface PoiMapHandle {
  pois(pois: readonly MapPoi[]): void;
  /** Draws the weather stations and the webcams; `open` is the one shown. */
  places(places: readonly MapPlace[], open: PlaceId | null): void;
  /** Puts a pin on a place, or takes it away (null). */
  mark(place: Place | null): void;
  /** Brings a place near, in the middle. */
  center(place: Place): void;
  /** Brings these places into view. */
  fit(places: readonly Place[]): void;
  /** Changes the map under the signs; false when that style cannot be had. */
  setStyle(id: MapStyleId): Promise<boolean>;
  remove(): void;
}

/** Near enough for every sign to be by itself. */
const NEAR_ZOOM = 14;
const FIT = { padding: 56, maxZoom: 13, animate: false };

/** The map of the points of interest. Behind a service, as the other maps are, so the page can be tested without it. */
@Injectable({ providedIn: 'root' })
export class PoiMapRenderer {
  /** The map in the element; null when the browser cannot show it. */
  async render(
    element: HTMLElement,
    events: PoiMapEvents,
    style: MapStyleId = 'standard',
  ): Promise<PoiMapHandle | null> {
    const [maplibre, first] = await Promise.all([loadMapLibre(), firstBase(style)]);
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        ...mapGestures(),
        ...AOSTA_VALLEY,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        // The altitude of a new one comes from the terrain
        attributionControl: { compact: false, customAttribution: TERRAIN_ATTRIBUTION },
        style: overBase(first.base, { sources: {}, layers: [] }),
      });
    } catch (error) {
      // No WebGL in this browser: MapLibre cannot create its context
      console.error('The map of the points of interest cannot be created', error);
      return null;
    }
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
    const pois = installPoiLayer(map, {
      name: new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: NAME_OFFSET }),
      pick: (key) => events.pick(key),
      far: (far) => events.far(far),
    });
    map.on('click', (event) => {
      if (!pois.press(event.point)) {
        const { lng, lat } = event.lngLat.wrap();
        events.touch([lng, lat]);
      }
    });
    const places = installPlaces(
      map,
      (element) => new maplibre.Marker({ element }),
      (id) => events.place(id),
    );
    const pin = new maplibre.Marker({ element: touchedSign(), anchor: 'bottom' });
    return {
      pois: pois.show,
      places: (shown, open) => {
        places.show(shown);
        places.open(open);
      },
      mark: (place) => {
        if (place) {
          pin.setLngLat([...place]).addTo(map);
        } else {
          pin.remove();
        }
      },
      center: (place) =>
        map.easeTo({ center: [...place], zoom: Math.max(map.getZoom(), NEAR_ZOOM) }),
      fit: (places) => {
        if (places.length > 0) {
          const view = trackView(places.map(([lon, lat]) => [lon, lat]));
          map.fitBounds('bounds' in view ? view.bounds : [view.center, view.center], FIT);
        }
      },
      setStyle: styleSwitcher(map, first.id),
      remove: () => map.remove(),
    };
  }
}

/** The map to look at the points of interest, and to choose a place for a new one. */
@Component({
  selector: 'app-poi-map',
  imports: [HomeButton, MapButtons, LayersPanel],
  host: { class: 'block' },
  template: `
    <div
      class="relative h-[28rem] w-full overflow-hidden rounded-2xl border border-hairline sm:h-[34rem]"
    >
      <div #map class="h-full w-full" role="region" aria-label="Mappa dei POI"></div>
      @if (status() === 'ready') {
        <app-map-buttons [failed]="styleFailed()">
          <app-layers-panel [far]="far()" />
          <app-home-button (pressed)="ready()?.center($event)" />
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
export class PoiMap {
  readonly pois = input.required<readonly MapPoi[]>();
  /** The place chosen for a new one. */
  readonly mark = input<Place | null>(null);
  /** The weather stations and the webcams switched on. */
  readonly places = input<readonly MapPlace[]>([]);
  /** The one shown. */
  readonly place = input<PlaceId | null>(null);
  readonly picked = output<MapPoi>();
  readonly placePicked = output<PlaceId>();
  readonly touched = output<Place>();

  protected readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  /** The style chosen could not be loaded: the map is still the one before. */
  protected readonly styleFailed = signal(false);
  /** The map is too far for the points of interest to be on it. */
  protected readonly far = signal(false);

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(PoiMapRenderer);
  private readonly style = inject(MapStyleChoice).chosen;
  private readonly handle = signal<PoiMapHandle | null>(null);
  /** Whether fit() and center() reach a map. */
  readonly ready = this.handle.asReadonly();

  constructor() {
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      this.handle()?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      let drawn: PoiMapHandle | null;
      try {
        drawn = await this.renderer.render(
          this.element().nativeElement,
          {
            pick: (key) => {
              const poi = this.pois().find((p) => p.key === key);
              if (poi) {
                this.picked.emit(poi);
              }
            },
            touch: (place) => this.touched.emit(place),
            place: (id) => this.placePicked.emit(id),
            far: (far) => this.far.set(far),
          },
          this.style(),
        );
      } catch (error) {
        // Offline, or a deploy removed the map's chunk
        console.error('The map of the points of interest could not be loaded', error);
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
    effect(() => {
      const pois = this.pois();
      this.handle()?.pois(pois);
    });
    effect(() => {
      const [places, open] = [this.places(), this.place()];
      this.handle()?.places(places, open);
    });
    effect(() => {
      const mark = this.mark();
      this.handle()?.mark(mark);
    });
  }

  fit(places: readonly Place[]): void {
    this.handle()?.fit(places);
  }

  /** Brings a place into view, with the map. */
  center(place: Place): void {
    this.handle()?.center(place);
    // Optional call: jsdom has no scrollIntoView
    this.element().nativeElement.scrollIntoView?.({ block: 'center' });
  }
}
