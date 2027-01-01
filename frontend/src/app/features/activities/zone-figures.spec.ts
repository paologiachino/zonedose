import { zoneFigures, zoneStarts } from './zone-figures';

/** A second at each value from 100 up to 199. */
const VALUES = Array.from({ length: 100 }, (_, i) => 100 + i);
const SECONDS = VALUES.map((_, i) => i);

describe('zoneStarts', () => {
  it('finds where each zone starts from the time spent in it', () => {
    // 20 s in Z1, 30 in Z2, 25 in Z3, 15 in Z4, 9 in Z5: the last point has no duration
    expect(zoneStarts(VALUES, SECONDS, [20, 30, 25, 15, 9])).toEqual([0, 120, 150, 175, 190]);
  });

  it('does not mind the order of the values nor the time below the first zone', () => {
    const shuffled = [...VALUES.slice(50, 99), ...VALUES.slice(0, 50), 199];
    expect(zoneStarts(shuffled, SECONDS, [5, 30, 25, 15, 9])).toEqual([0, 120, 150, 175, 190]);
  });

  it('leaves unknown the start of a zone never reached', () => {
    expect(zoneStarts(VALUES, SECONDS, [20, 30, 49, 0, 0])).toEqual([0, 120, 150, null, null]);
  });

  it('does not count a pause as time at the value before it', () => {
    // An hour stopped after the point at 130
    const paused = SECONDS.map((s) => (s > 30 ? s + 3600 : s));
    expect(zoneStarts(VALUES, paused, [20, 30, 25, 15, 9])?.slice(2)).toEqual([150, 175, 190]);
  });

  it('gives up when the track does not match the time in zones', () => {
    expect(zoneStarts(VALUES, SECONDS, [1000, 2000, 500, 300, 100])).toBeNull();
    expect(
      zoneStarts(
        VALUES.map(() => null),
        SECONDS,
        [20, 30, 25, 15, 9],
      ),
    ).toBeNull();
    expect(zoneStarts([], [], [20, 30, 25, 15, 9])).toBeNull();
  });
});

describe('zoneFigures', () => {
  const IN_ZONE = [20, 30, 25, 15, 0];

  it('gives the average and the maximum, each with its zone', () => {
    expect(zoneFigures(149.6, 185, 'bpm', IN_ZONE, [0, 120, 150, 175, null])).toEqual([
      { label: 'Media', text: '150 bpm', zone: 3 },
      { label: 'Massima', text: '185 bpm', zone: 4 },
    ]);
  });

  it('knows the zone of the maximum also without the limits: the highest with time in it', () => {
    expect(zoneFigures(150, 185, 'bpm', IN_ZONE, null)).toEqual([
      { label: 'Media', text: '150 bpm', zone: null },
      { label: 'Massima', text: '185 bpm', zone: 4 },
    ]);
  });

  it('leaves out what the watch did not record', () => {
    expect(zoneFigures(null, 185, 'W', IN_ZONE, null).map((f) => f.label)).toEqual(['Massima']);
    expect(zoneFigures(null, null, 'W', IN_ZONE, null)).toEqual([]);
  });
});
