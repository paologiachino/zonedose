import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  viewChild,
} from '@angular/core';

import type { TrackRange } from './elevation';

/** A map drawn in an element: what the page can change on it afterwards. */
export interface TrackMapHandle {
  /** Draws a stretch of the track over it, or removes it (null). */
  highlight(range: TrackRange | null): void;
  /** Marks a point of the track, or removes the mark (null). */
  position(index: number | null): void;
  remove(): void;
}

/** The stretch selected on the elevation profile: the comparison colour. */
const HIGHLIGHT_COLOUR = '#f97316';

/**
 * Draws a track on a map. Behind a service so the pages can be tested without
 * a real map (jsdom has no layout), and so the map provider can change in one place.
 */
@Injectable({ providedIn: 'root' })
export class TrackMapRenderer {
  /** Draws the track in the element; returns what changes and removes the map. */
  async render(
    element: HTMLElement,
    coordinates: readonly [number, number][],
  ): Promise<TrackMapHandle> {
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

    // Over the track, created once and moved; the map keeps the user's zoom
    const stretch = L.polyline([], { color: HIGHLIGHT_COLOUR, weight: 6, opacity: 0.9 });
    const point = L.circleMarker(latLngs[0], {
      radius: 5,
      color: '#0f172a',
      weight: 2,
      fillColor: '#ffffff',
      fillOpacity: 1,
    });
    return {
      highlight: (range) => {
        if (range) {
          stretch.setLatLngs(latLngs.slice(range.from, range.to + 1)).addTo(map);
        } else {
          stretch.remove();
        }
      },
      position: (index) => {
        const at = index === null ? undefined : latLngs[index];
        if (at) {
          point.setLatLng(at).addTo(map);
        } else {
          point.remove();
        }
      },
      remove: () => map.remove(),
    };
  }
}

/** The map of one track, with an optional stretch and point drawn over it. */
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
  /** A stretch of the track to draw over it, as track indexes. */
  readonly highlight = input<TrackRange | null>(null);
  /** A point of the track to mark, as a track index. */
  readonly position = input<number | null>(null);

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly renderer = inject(TrackMapRenderer);
  private handle?: TrackMapHandle;

  constructor() {
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      this.handle?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      const handle = await this.renderer.render(this.element().nativeElement, this.coordinates());
      if (destroyed) {
        handle.remove();
        return;
      }
      this.handle = handle;
      // What was asked while Leaflet was loading
      handle.highlight(this.highlight());
      handle.position(this.position());
    });
    effect(() => {
      const range = this.highlight();
      this.handle?.highlight(range);
    });
    effect(() => {
      const index = this.position();
      this.handle?.position(index);
    });
  }
}
