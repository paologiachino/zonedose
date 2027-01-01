import type { GarminTrack } from '../garmin/garmin.service';
import { slopeColour, slopes } from './slope';

/** Synthetic: heading east, with these metres and altitudes. */
function track(metres: (number | null)[], altitudes: (number | null)[]): GarminTrack {
  return {
    distance_m: metres,
    altitude_m: altitudes,
    // 0.000127° at 45° N is about 10 m
    coordinates: altitudes.map((_, i) => [7.3 + i * 0.000127, 45]),
  } as unknown as GarminTrack;
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const rounded = (values: (number | null)[]) => values.map((v) => v && Math.round(v * 10) / 10);

describe('slopes', () => {
  it('gives a steady slope whole, also at the ends', () => {
    const up = track(
      range(50).map((i) => i * 10),
      range(50).map((i) => 500 + i),
    );
    expect(rounded(slopes(up, range(50)))).toEqual(range(50).map(() => 10));
    const down = track([0, 1000], [600, 550]);
    expect(rounded(slopes(down, [0, 1]))).toEqual([-5, -5]);
  });

  it('averages about 100 m, so that noise is not a climb', () => {
    const noisy = track(
      range(200).map((i) => i * 5),
      range(200).map((i) => 500 + (i % 2)),
    );
    expect(Math.max(...slopes(noisy, range(200)).map((s) => Math.abs(s!)))).toBeLessThan(2);
  });

  it('skips stops and missing altitudes', () => {
    const t = track([0, 100, 100, 100, 200, 300], [500, 510, 512, 509, null, 530]);
    expect(rounded(slopes(t, [0, 5]))).toEqual([10, 10]);
  });

  it('goes by the coordinates without distances, and knows nothing without a length', () => {
    const t = track(
      range(30).map(() => null),
      range(30).map((i) => 500 + i),
    );
    expect(slopes(t, [15])[0]).toBeCloseTo(10, 0);
    expect(slopes(track([0, 0], [500, 510]), [0, 1])).toEqual([null, null]);
    expect(slopes(track([0, 10], [null, null]), [0, 1])).toEqual([null, null]);
  });
});

describe('slopeColour', () => {
  it('is green down to any descent, deep red from 12 %, shaded between', () => {
    const green = 'rgba(47, 158, 68, 1)';
    expect([-30, 0, 2].map((p) => slopeColour(p))).toEqual([green, green, green]);
    expect(slopeColour(6)).toBe('rgba(242, 183, 5, 1)');
    expect([12, 40].map((p) => slopeColour(p, 0.2))).toEqual([
      'rgba(201, 21, 27, 0.2)',
      'rgba(201, 21, 27, 0.2)',
    ]);
    // Halfway between 4 and 6
    expect(slopeColour(5)).toBe('rgba(203, 184, 15, 1)');
  });
});
