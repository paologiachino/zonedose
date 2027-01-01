import type { Map as MapLibreMap, Marker } from 'maplibre-gl';

import type { MapPlace, PlaceId } from './map-signs';
import { installPlaces } from './place-markers';

const place = (id: number, lon: number): MapPlace => ({
  kind: 'station',
  id,
  label: `Station ${id}`,
  at: [lon, 45.7],
  near: false,
});

describe('installPlaces', () => {
  let zoom: number;
  let west: number;
  let listeners: Record<string, () => void>;
  let onMap: Set<HTMLElement>;
  let pressed: PlaceId[];

  const install = () => {
    const map = {
      on: (type: string, listener: () => void) => (listeners[type] = listener),
      getZoom: () => zoom,
      getBounds: () => ({ contains: ([lon]: [number, number]) => lon >= west }),
    } as unknown as MapLibreMap;
    const marker = (element: HTMLElement) => {
      const made = {
        setLngLat: () => made,
        addTo: () => (onMap.add(element), made),
        remove: () => onMap.delete(element),
      };
      return made as unknown as Marker;
    };
    return installPlaces(map, marker, (id) => pressed.push(id));
  };

  beforeEach(() => {
    [zoom, west, onMap, pressed, listeners] = [12, 7, new Set(), [], {}];
  });

  it('draws the places, and keeps the buttons of those that stay', () => {
    const places = install();
    expect(places.show([place(1, 7.3), place(2, 7.4)])).toBe(true);
    places.open(2);
    const second = places.button(2)!;
    expect(places.show([place(1, 7.3), place(2, 7.4)])).toBe(false);
    expect(places.show([{ ...place(2, 7.4), near: true }, place(3, 7.5)])).toBe(true);
    expect(places.button(2)).toBe(second);
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(places.button(1)).toBeUndefined();
    expect(onMap.size).toBe(2);
    places.button(3)!.click();
    expect(pressed).toEqual([3]);
  });

  it('takes the keyboard only through those in view', () => {
    const places = install();
    places.show([place(1, 7.3), place(2, 7.9)]);
    const [first, second] = [places.button(1)!, places.button(2)!];
    expect([first.tabIndex, second.tabIndex]).toEqual([0, 0]);
    west = 7.5;
    listeners['moveend']();
    expect([first.tabIndex, second.tabIndex]).toEqual([-1, 0]);
  });

  it('shows them only from where the points of interest are shown', () => {
    zoom = 11.9;
    const places = install();
    places.show([place(1, 7.3)]);
    const button = places.button(1)!;
    expect(button.hidden).toBe(true);
    zoom = 12;
    listeners['zoom']();
    expect(button.hidden).toBe(false);
    zoom = 9;
    listeners['zoom']();
    expect(button.hidden).toBe(true);
  });
});
