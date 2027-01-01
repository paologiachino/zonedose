// Types only: MapLibre itself is loaded on demand
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';

import { POI_ZOOM } from '../poi/poi-layer';
import { MapPlace, placeButton, PlaceId } from './map-signs';

export interface PlaceMarkers {
  /** Draws the places; false when they are those already there, which stay as they are. */
  show(places: readonly MapPlace[]): boolean;
  /** Marks the one whose values are shown. */
  open(id: PlaceId | null): void;
  /** The button of a place on the map. */
  button(id: PlaceId): HTMLButtonElement | undefined;
}

/**
 * The weather stations and the webcams on a map, from the same distance as the points of interest: HTML, so that
 * they are buttons for the keyboard too.
 */
export function installPlaces(
  map: MapLibreMap,
  marker: (element: HTMLElement) => Marker,
  press: (id: PlaceId) => void,
): PlaceMarkers {
  let drawn: readonly MapPlace[] = [];
  let opened: PlaceId | null = null;
  const markers = new Map<PlaceId, { marker: Marker; button: HTMLButtonElement }>();

  /** The keyboard goes only through those in view: there can be more than a hundred. */
  const measure = () => {
    const bounds = map.getBounds();
    const far = map.getZoom() < POI_ZOOM;
    for (const { id, at } of drawn) {
      const button = markers.get(id)?.button;
      if (button) {
        button.tabIndex = bounds.contains(at) ? 0 : -1;
        button.hidden = far;
      }
    }
  };
  const open = (id: PlaceId | null) => {
    opened = id;
    markers.forEach(({ button }, key) => button.setAttribute('aria-expanded', String(key === id)));
  };
  map.on('moveend', measure);
  // Also while it is still zooming, as the points of interest
  let wasFar = map.getZoom() < POI_ZOOM;
  map.on('zoom', () => {
    const far = map.getZoom() < POI_ZOOM;
    if (far !== wasFar) {
      wasFar = far;
      measure();
    }
  });

  return {
    show: (places) => {
      if (JSON.stringify(places) === JSON.stringify(drawn)) {
        return false;
      }
      const same = new Map(drawn.map((place) => [place.id, JSON.stringify(place.at)]));
      drawn = places;
      const ids = new Set(places.map((place) => place.id));
      for (const [id, { marker: old }] of markers) {
        if (!ids.has(id)) {
          old.remove();
          markers.delete(id);
        }
      }
      for (const place of places) {
        const known = markers.get(place.id);
        if (known) {
          // The same button: it may have the focus
          if (same.get(place.id) !== JSON.stringify(place.at)) {
            known.marker.setLngLat(place.at);
          }
          known.button.setAttribute('aria-label', place.label);
        } else {
          const button = placeButton(place, () => press(place.id));
          markers.set(place.id, {
            button,
            marker: marker(button).setLngLat(place.at).addTo(map),
          });
        }
      }
      open(opened);
      measure();
      return true;
    },
    open,
    button: (id) => markers.get(id)?.button,
  };
}
