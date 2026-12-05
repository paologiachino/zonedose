import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injectable,
  input,
  viewChild,
} from '@angular/core';

/**
 * Draws a track on a map. Behind a service so the pages can be tested without
 * a real map (jsdom has no layout), and so the map provider can change in one place.
 */
@Injectable({ providedIn: 'root' })
export class TrackMapRenderer {
  /** Draws the track in the element; returns what removes the map. */
  async render(
    element: HTMLElement,
    coordinates: readonly [number, number][],
  ): Promise<() => void> {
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
    return () => map.remove();
  }
}

/** The map of one track. */
@Component({
  selector: 'app-track-map',
  template: `<div
    #map
    class="h-96 w-full rounded-md border border-slate-200"
    role="img"
    aria-label="Mappa del percorso"
  ></div>`,
})
export class TrackMap {
  readonly coordinates = input.required<[number, number][]>();

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(TrackMapRenderer);

  constructor() {
    const destroyRef = inject(DestroyRef);
    let remove: (() => void) | undefined;
    let destroyed = false;
    destroyRef.onDestroy(() => {
      destroyed = true;
      remove?.();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      const cleanup = await this.renderer.render(this.element().nativeElement, this.coordinates());
      if (destroyed) {
        cleanup();
      } else {
        remove = cleanup;
      }
    });
  }
}
