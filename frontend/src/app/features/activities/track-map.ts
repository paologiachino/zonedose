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

/**
 * Draws a track on a map. Behind a service so the pages can be tested without
 * a real map (jsdom has no layout), and so the map provider can change in one place.
 */
@Injectable({ providedIn: 'root' })
export class TrackMapRenderer {
  /** Draws the track in the element; null when the browser cannot show the map. */
  async render(
    element: HTMLElement,
    coordinates: readonly [number, number][],
  ): Promise<TrackMapHandle | null> {
    // Leaflet is loaded only when a map is shown, so other pages stay light
    const module = await import('leaflet');
    // Leaflet is a CommonJS package: depending on the bundler it comes as the
    // module itself or as its default export
    const L = (module as unknown as { default?: typeof module }).default ?? module;
    const latLngs = coordinates.map(([lon, lat]) => L.latLng(lat, lon));
    const map = L.map(element, { scrollWheelZoom: false });
    // OpenStreetMap's tiles: free for light use, with the attribution shown.
    // The tile server sees which area is displayed.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    const line = L.polyline(latLngs, { color: '#4f46e5', weight: 4 }).addTo(map);
    // Circles rather than markers: no image files to ship
    L.circleMarker(latLngs[0], { radius: 6, color: '#16a34a', fillOpacity: 1 })
      .bindTooltip('Partenza')
      .addTo(map);
    L.circleMarker(latLngs[latLngs.length - 1], { radius: 6, color: '#dc2626', fillOpacity: 1 })
      .bindTooltip('Arrivo')
      .addTo(map);
    map.fitBounds(line.getBounds(), { padding: [16, 16] });
    return { remove: () => map.remove() };
  }
}

/** The map of one track. */
@Component({
  selector: 'app-track-map',
  template: `<div class="relative h-96 w-full overflow-hidden rounded-md border border-slate-200">
    <div #map class="h-full w-full" role="img" aria-label="Mappa del percorso"></div>
    @if (status() === 'unavailable') {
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
  /** Whether the map is still coming, drawn, or impossible in this browser. */
  readonly status = signal<'loading' | 'ready' | 'unavailable'>('loading');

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
      const drawn = await this.renderer.render(this.element().nativeElement, this.coordinates());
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
