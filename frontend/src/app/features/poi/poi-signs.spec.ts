import { COLOURS, drawSign, signNamed, signOf, SYMBOLS } from './poi-signs';
import type { PoiKind } from './poi.service';
import { KIND_NAMES, MapPoi } from './poi.store';

const poi = (source: MapPoi['source'], kind: PoiKind) => ({ source, kind }) as MapPoi;

describe('signs of the points of interest', () => {
  it('has one for each source and kind', () => {
    const kinds = Object.keys(KIND_NAMES) as PoiKind[];
    const named = (['mine', 'shared', 'osm'] as const).flatMap((source) =>
      kinds.map((kind) => signOf(poi(source, kind))),
    );
    expect(new Set(named).size).toBe(3 * kinds.length);
    for (const name of named) {
      expect(signNamed(name)).not.toBeNull();
    }
    // What it is stays the same whosever it is
    const of = (source: MapPoi['source']) => signNamed(signOf(poi(source, 'hut')));
    expect(of('mine')).toMatchObject({ symbol: SYMBOLS.hut, colours: COLOURS.mine });
    expect(of('osm')).toMatchObject({ symbol: SYMBOLS.hut, colours: COLOURS.osm });
    expect(new Set(Object.values(SYMBOLS).map((s) => JSON.stringify(s))).size).toBe(
      kinds.length + 1,
    );
  });

  it('leaves alone the images of the map', () => {
    for (const other of [
      'bus',
      'poi-',
      'poi-count-45',
      'poi-constructor',
      'poi-elsewhere',
      'poi-mine',
      'poi-mine-shop',
    ]) {
      expect(signNamed(other)).toBeNull();
      expect(drawSign(other)).toBeNull();
    }
  });
});
