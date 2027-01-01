import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { baseStyle, firstBase, MapStyleChoice, overBase, styleSwitcher } from './map-styles';

const PROVIDED = {
  version: 8,
  name: 'Synthetic',
  center: [1, 2],
  glyphs: 'https://fonts.test/{fontstack}/{range}.pbf',
  sources: { route: { type: 'vector', url: 'https://tiles.test/a.json' } },
  layers: [
    { id: 'background', type: 'background' },
    { id: 'route', type: 'line', source: 'route', 'source-layer': 'roads' },
  ],
};
const DRAWINGS = {
  sources: { route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
  layers: [{ id: 'route', type: 'line', source: 'route' }],
} as Pick<StyleSpecification, 'sources' | 'layers'>;

describe('map styles', () => {
  let answer: () => Promise<Response>;
  let fetched: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    answer = async () => new Response(JSON.stringify(PROVIDED));
    fetched = vi.fn(() => answer());
    vi.stubGlobal('fetch', fetched);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the choice in the browser, and only one it knows', () => {
    expect(new MapStyleChoice().chosen()).toBe('standard');
    new MapStyleChoice().choose('winter');
    expect(new MapStyleChoice().chosen()).toBe('winter');
    new MapStyleChoice().choose('elsewhere');
    expect(new MapStyleChoice().chosen()).toBe('winter');
    localStorage.setItem('zonedose.map-style', 'https://elsewhere.test');
    expect(new MapStyleChoice().chosen()).toBe('standard');
  });

  it('asks nothing of a provider for the maps made of images, and gives their credit', async () => {
    for (const [id, credit] of [
      ['standard', 'openstreetmap.org/copyright'],
      ['topo', 'opentopomap.org'],
    ] as const) {
      const { sources } = await baseStyle(id);
      expect(JSON.stringify(sources)).toContain(credit);
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it('puts the drawings over the map, also when both use the same names', async () => {
    const style = overBase(await baseStyle('hiking'), DRAWINGS);
    expect(fetched.mock.calls[0][0]).toBe('https://styles.maptoolkit.org/hiking.json');
    expect(Object.keys(style.sources)).toEqual(['base:route', 'route']);
    expect(style.layers.map((l) => l.id)).toEqual(['base:background', 'base:route', 'route']);
    expect(style.layers[1]).toMatchObject({ source: 'base:route', 'source-layer': 'roads' });
    // The camera is the page's
    expect(style.center).toBeUndefined();

    // Another map under them: the drawings stay, the old map does not
    const next = overBase(await baseStyle('standard'), style);
    expect(next.layers.map((l) => l.id)).toEqual(['base:standard', 'route']);
    expect(next.glyphs).toBeUndefined();
  });

  it('starts with the standard map when the one chosen cannot be had', async () => {
    answer = async () => new Response('', { status: 503 });
    expect((await firstBase('hiking')).id).toBe('standard');
    answer = () => Promise.reject(new TypeError('offline'));
    expect((await firstBase('hiking')).id).toBe('standard');
  });

  describe('changing it', () => {
    function fakeMap() {
      const events = new Map<string, () => void>();
      const controls = new Set<unknown>();
      const map = {
        once: (name: string, then: () => void) => events.set(name, then),
        hasControl: (c: unknown) => controls.has(c),
        addControl: (c: unknown) => controls.add(c),
        removeControl: (c: unknown) => controls.delete(c),
        getStyle: () => DRAWINGS,
        setStyle: vi.fn(),
      };
      return { map, controls, fire: (name: string) => events.get(name)?.() };
    }

    it('waits for the first map, and shows the logo with the maps that want it', async () => {
      const { map, controls, fire } = fakeMap();
      const changed = vi.fn();
      const set = styleSwitcher(map as unknown as MapLibreMap, 'standard', changed);
      expect(controls.size).toBe(0);

      const done = set('winter');
      await new Promise((r) => setTimeout(r));
      expect(map.setStyle).not.toHaveBeenCalled();
      fire('load');
      expect(await done).toBe(true);
      expect(map.setStyle).toHaveBeenCalledOnce();
      expect(changed).toHaveBeenCalledWith('winter');
      expect(controls.size).toBe(1);

      expect(await set('topo')).toBe(true);
      expect(controls.size).toBe(0);
    });

    it('leaves the map as it is when the style does not come', async () => {
      const { map, controls, fire } = fakeMap();
      const set = styleSwitcher(map as unknown as MapLibreMap, 'standard');
      fire('load');
      answer = async () => new Response('', { status: 500 });
      expect(await set('hiking')).toBe(false);
      expect(map.setStyle).not.toHaveBeenCalled();
      expect(controls.size).toBe(0);
      expect(await set('standard')).toBe(true);
    });

    it('draws only the last one asked for, and nothing on a map that is gone', async () => {
      const { map, fire } = fakeMap();
      const changed = vi.fn();
      const set = styleSwitcher(map as unknown as MapLibreMap, 'standard', changed);
      fire('load');
      await Promise.all([set('hiking'), set('winter')]);
      expect(changed.mock.calls).toEqual([['winter']]);

      fire('remove');
      await set('topo');
      expect(map.setStyle).toHaveBeenCalledOnce();
    });
  });
});
