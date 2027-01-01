import { drawnClimb, joinLegs, straightPlaces } from './drawn-line';

describe('joinLegs', () => {
  const A: [number, number] = [7.3, 45.7];
  const B: [number, number] = [7.3, 45.71];
  const C: [number, number] = [7.3, 45.72];

  it('has a shared place once, with the altitude either leg knows', () => {
    const line = joinLegs([
      { coordinates: [A, B], altitude_m: [600, null] },
      { coordinates: [B, C], altitude_m: [650, 700] },
    ]);
    expect(line.coordinates).toEqual([A, B, C]);
    expect(line.altitude_m).toEqual([600, 650, 700]);
    expect(line.at).toEqual([0, 1, 2]);
    expect(line.distance_m[0]).toBe(0);
    expect(line.distance_m[2]).toBeCloseTo(2224, -1);
  });

  it('keeps both ends where the engine moved one to the road', () => {
    const near: [number, number] = [7.3001, 45.71];
    const line = joinLegs([
      { coordinates: [A, near], altitude_m: [null, null] },
      { coordinates: [B, C], altitude_m: [650, 700] },
    ]);
    expect(line.coordinates).toEqual([A, near, B, C]);
    expect(line.at).toEqual([0, 1, 3]);
  });

  it('has a position of its own also for a point on the same place', () => {
    const line = joinLegs([
      { coordinates: [A, B], altitude_m: [600, 650] },
      { coordinates: [B, B], altitude_m: [null, null] },
      { coordinates: [B, C], altitude_m: [650, 700] },
    ]);
    expect(line.at).toEqual([0, 1, 2, 3]);
    expect(line.distance_m[2]).toBe(line.distance_m[1]);
  });

  it('takes legs of very many points', () => {
    const coordinates = Array.from(
      { length: 200_000 },
      (_, i) => [7 + i / 1e6, 45] as [number, number],
    );
    const line = joinLegs([{ coordinates, altitude_m: coordinates.map(() => null) }]);
    expect(line.at).toEqual([0, 199_999]);
  });
});

describe('drawnClimb', () => {
  it('counts summits between points far apart in full, as the server does', () => {
    const climb = drawnClimb({
      distance_m: [0, 1000, 2000, 3000],
      altitude_m: [600, 650, 630, 700],
    })!;
    expect(Math.abs(climb.gain - 120)).toBeLessThan(6);
    expect(Math.abs(climb.loss - 20)).toBeLessThan(5);
  });

  it('passes over what has no altitude', () => {
    const climb = drawnClimb({ distance_m: [0, 500, 1000], altitude_m: [600, null, 700] })!;
    expect(climb.gain).toBeCloseTo(100, 0);
    expect(drawnClimb({ distance_m: [0, 1], altitude_m: [600, null] })).toBeNull();
  });

  it('does not break on a line without length', () => {
    expect(drawnClimb({ distance_m: [0, 0], altitude_m: [600, 600] })).toEqual({
      gain: 0,
      loss: 0,
    });
  });
});

describe('straightPlaces', () => {
  it('goes from one end to the other in steps of at most 25 m', () => {
    const places = straightPlaces([7.3, 45.7], [7.3, 45.71]);
    expect(places).toHaveLength(46);
    expect(places[0]).toEqual([7.3, 45.7]);
    expect(places.at(-1)).toEqual([7.3, 45.71]);
    expect(straightPlaces([7.3, 45.7], [7.3, 46.5])).toHaveLength(1001);
    expect(straightPlaces([7.3, 45.7], [7.3, 45.7])).toHaveLength(2);
  });
});
