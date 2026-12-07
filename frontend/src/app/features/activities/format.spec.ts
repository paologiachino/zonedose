import {
  activityTypeLabel,
  average,
  formatDistance,
  formatDuration,
  formatPace,
  trackLength,
} from './format';

describe('format', () => {
  it('writes distances in km with an Italian comma, metres below 1 km', () => {
    expect(formatDistance(10512)).toBe('10,51 km');
    expect(formatDistance(850.4)).toBe('850 m');
    expect(formatDistance(null)).toBe('—');
  });

  it('writes durations as h:mm:ss or m:ss', () => {
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(2707)).toBe('45:07');
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(null)).toBe('—');
  });

  it('writes the pace per kilometre', () => {
    expect(formatPace(3120, 10000)).toBe('5:12 /km');
    expect(formatPace(3120, 0)).toBe('—');
  });

  it('names the common activity types in Italian', () => {
    expect(activityTypeLabel('running')).toBe('Corsa');
    expect(activityTypeLabel('stand_up_paddleboarding')).toBe('stand up paddleboarding');
    expect(activityTypeLabel(null)).toBe('Attività');
  });

  it('measures a track on the Earth: one degree of latitude is about 111 km', () => {
    expect(
      trackLength([
        [7.68, 45],
        [7.68, 46],
      ]),
    ).toBeCloseTo(111195, -2);
    expect(trackLength([[7.68, 45]])).toBe(0);
  });

  it('averages what was recorded, skipping gaps', () => {
    expect(average([140, null, 150])).toBe(145);
    expect(average([null, null])).toBeNull();
  });
});
