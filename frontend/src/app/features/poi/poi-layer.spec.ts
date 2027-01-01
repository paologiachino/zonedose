import type { Map as MapLibreMap, Popup } from 'maplibre-gl';

import { installPoiLayer } from './poi-layer';
import type { MapPoi } from './poi.store';

const POI: MapPoi = {
  key: 'osm:node/1',
  source: 'osm',
  kind: 'hut',
  name: 'Synthetic hut',
  at: [7.3, 45.7],
  altitude: null,
  owner: null,
  note: null,
  osmRef: 'node/1',
};
// Beside the middle of the head of a drop that stands on 10,30
const TOUCH = { x: 10, y: 10 };
const found = (at: number[], properties: object) => ({
  geometry: { type: 'Point', coordinates: at },
  properties,
});

describe('installPoiLayer', () => {
  const source = { setData: vi.fn() };
  let load: () => void;
  let zoom: number;
  let zoomed: () => void;
  let added: { source?: Record<string, unknown>; layer?: unknown; before?: string };
  let under: ReturnType<typeof found>[];
  const pick = vi.fn();
  const far = vi.fn();

  function install(always = false) {
    added = {};
    zoom = 9;
    under = [];
    vi.clearAllMocks();
    const map = {
      setMissingStyleImageResolver: vi.fn(),
      once: (_: string, work: () => void) => (load = work),
      on: (name: string, work: () => void) => {
        if (name === 'zoom') {
          zoomed = work;
        }
      },
      addSource: (_: string, s: Record<string, unknown>) => (added.source = s),
      addLayer: (layer: unknown, before: string) => Object.assign(added, { layer, before }),
      getLayer: () => added.before,
      getSource: () => added.source && source,
      queryRenderedFeatures: () => under,
      project: ([x, y]: number[]) => ({ x, y }),
      getZoom: () => zoom,
    };
    return installPoiLayer(map as unknown as MapLibreMap, {
      before: 'route',
      name: {} as Popup,
      pick,
      far,
      always,
    });
  }

  it('can be on the map from any distance', () => {
    install(true);
    load();
    expect(added.layer).toMatchObject({ minzoom: 0 });
    expect(far).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('draws them under the route, with what was asked while the map was coming', () => {
    const layer = install();
    layer.show([POI]);
    expect(layer.press(TOUCH)).toBe(false);
    load();
    expect(added.before).toBe('route');
    expect(added.source).toMatchObject({
      data: { features: [{ properties: { key: 'osm:node/1', sign: 'poi-osm-hut' } }] },
    });
    layer.show([]);
    expect(source.setData).toHaveBeenLastCalledWith({ type: 'FeatureCollection', features: [] });
  });

  it('picks the nearest one touched, and the one on top of two together', () => {
    const layer = install();
    load();
    under = [
      // Its tip is under the finger, its head is not
      found([10, 10], { key: 'far' }),
      found([11, 30], { key: 'top' }),
      found([11, 30], { key: 'below' }),
    ];
    expect(layer.press(TOUCH)).toBe(true);
    expect(pick.mock.calls).toEqual([['top']]);
    under = [];
    expect(layer.press(TOUCH)).toBe(false);
    expect(pick).toHaveBeenCalledOnce();
  });

  it('has them only from near, and says when the map is too far', () => {
    install();
    load();
    expect(added.layer).toMatchObject({ minzoom: 12 });
    expect(added.source).not.toHaveProperty('cluster');
    for (zoom of [9, 11.9, 12, 14, 11]) {
      zoomed();
    }
    // Once at the start, then only when it changes
    expect(far.mock.calls).toEqual([[true], [false], [true]]);
  });
});
