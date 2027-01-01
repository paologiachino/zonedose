import type { GarminTrack } from '../garmin/garmin.service';
import { metAlong } from './met';
import type { MapPoi } from './poi.store';

/** Metres in a degree of latitude, and of longitude at the equator. */
const DEGREE = 111_320;

/** Through these metres east and north, on the equator: a point every 100 seconds and 1,000 m. */
function track(points: [number, number][], measured = true): GarminTrack {
  const none = points.map(() => null);
  return {
    activity_id: 5,
    started_at: '2026-11-01T06:30:00Z',
    coordinates: points.map(([x, y]) => [x / DEGREE, y / DEGREE]),
    seconds: points.map((_, i) => i * 100),
    altitude_m: none,
    heart_rate: none,
    distance_m: points.map((_, i) => (measured ? i * 1000 : null)),
    speed_mps: none,
    power_w: none,
    cadence_rpm: none,
  };
}

function place(name: string, x: number, y: number, kind: MapPoi['kind'] = 'hut'): MapPoi {
  const at: [number, number] = [x / DEGREE, y / DEGREE];
  return {
    key: name,
    source: 'osm',
    kind,
    name,
    at,
    altitude: null,
    owner: null,
    note: null,
    osmRef: name,
  };
}

const names = (pois: MapPoi[], points: [number, number][]) =>
  metAlong(pois, track(points)).map((m) => m.poi.name);

describe('metAlong', () => {
  const east: [number, number][] = [
    [0, 0],
    [1000, 0],
    [2000, 0],
    [3000, 0],
  ];

  it('keeps what is within 100 m of the track, 300 m for a lake, in the order they are met', () => {
    const pois = [
      place('late', 2500, 95),
      place('far', 1000, 105),
      place('lake', 1500, 290, 'lake'),
      place('far lake', 1500, 310, 'lake'),
      place('early', 500, -50),
      place('before the start', -150, 0),
    ];
    expect(names(pois, east)).toEqual(['early', 'lake', 'late']);
  });

  it('says how far, where and when, also between two points of the track', () => {
    const [met] = metAlong([place('hut', 1250, 40)], track(east));
    expect(met.away).toBeCloseTo(40, 0);
    expect(met.passages).toHaveLength(1);
    expect(met.passages[0].metres).toBeCloseTo(1250, 0);
    expect(met.passages[0].at.toISOString()).toBe('2026-11-01T06:32:05.000Z');
  });

  it('counts there and back as two, and a track that wavers around the limit as one', () => {
    const back: [number, number][] = [
      [0, 0],
      [1000, 0],
      [2000, 0],
      [1000, 5],
      [0, 5],
    ];
    const [twice] = metAlong([place('hut', 500, 0)], track(back));
    expect(twice.passages.map((p) => Math.round(p.metres))).toEqual([500, 3500]);

    const wavering: [number, number][] = [
      [0, 90],
      [50, 120],
      [100, 90],
      [150, 120],
      [200, 90],
    ];
    const [once] = metAlong([place('hut', 100, 0)], track(wavering));
    expect(once.passages).toHaveLength(1);
  });

  it('measures the length on the map where the watch did not', () => {
    const [met] = metAlong([place('hut', 1500, 0)], track(east, false));
    expect(met.passages[0].metres / 1000).toBeCloseTo(1.5, 1);
  });

  it('meets nothing on an empty track, and what is at a track of one point', () => {
    expect(names([place('hut', 0, 0)], [])).toEqual([]);
    expect(names([place('hut', 0, 50)], [[0, 0]])).toEqual(['hut']);
  });
});
