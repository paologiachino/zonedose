import { GarminActivity, Sport } from '../garmin/garmin.service';
import { formatKm, formatMeters, summarizeTraining } from './training-summary';

/** An activity starting at a local time (no zone: parsed as local). */
function ride(
  start: string,
  values: Partial<GarminActivity> & { sport?: Sport } = {},
): GarminActivity {
  return {
    id: 1,
    name: null,
    type: null,
    sport: 'cycling',
    start_time: start,
    duration_s: 3600,
    distance_m: 10000,
    elevation_gain_m: 100,
    average_hr: null,
    max_hr: null,
    calories: null,
    start_lat: null,
    start_lon: null,
    has_track: false,
    visibility: 'private',
    ...values,
  };
}

describe('summarizeTraining', () => {
  const WEEK = { from: '2026-12-01', to: '2026-12-07', today: '2026-12-07' };

  it('adds distance, elevation and time, skipping what is missing', () => {
    const s = summarizeTraining(
      [
        ride('2026-12-07T09:00:00', {
          distance_m: 64000,
          elevation_gain_m: 1280,
          duration_s: 11520,
        }),
        ride('2026-12-06T09:00:00', { distance_m: null, elevation_gain_m: null, duration_s: null }),
        ride('2026-12-06T18:00:00', { distance_m: 12000, elevation_gain_m: 210, duration_s: 3900 }),
      ],
      WEEK.from,
      WEEK.to,
      WEEK.today,
    );
    expect(s.distanceM).toBe(76000);
    expect(s.elevationM).toBe(1490);
    expect(s.durationS).toBe(15420);
    expect(s.count).toBe(3);
    expect(s.activeDays).toBe(2);
    expect(s.days).toBe(7);
  });

  it('draws one bar per day over 7 days, today current', () => {
    const s = summarizeTraining(
      [ride('2026-12-07T09:00:00', { distance_m: 64000 }), ride('2026-12-01T09:00:00')],
      WEEK.from,
      WEEK.to,
      WEEK.today,
    );
    expect(s.weekly).toBe(false);
    expect(s.bars.map((b) => b.label)).toEqual(['mar', 'mer', 'gio', 'ven', 'sab', 'dom', 'lun']);
    expect(s.bars.map((b) => b.meters)).toEqual([10000, 0, 0, 0, 0, 0, 64000]);
    expect(s.bars.map((b) => b.current)).toEqual([false, false, false, false, false, false, true]);
  });

  it('counts an activity after midnight on its local day', () => {
    const s = summarizeTraining([ride('2026-12-07T00:30:00')], WEEK.from, WEEK.to, WEEK.today);
    expect(s.bars.at(-1)?.meters).toBe(10000);
    expect(s.bars.at(-2)?.meters).toBe(0);
  });

  it('draws one bar per Monday-to-Sunday week over 30 days, only days in the period', () => {
    const s = summarizeTraining(
      [
        ride('2026-11-08T10:00:00', { distance_m: 5000 }),
        ride('2026-11-05T10:00:00', { distance_m: 99000 }),
        ride('2026-12-03T10:00:00', { distance_m: 20000 }),
        ride('2026-12-06T10:00:00', { distance_m: 30000 }),
        ride('2026-12-07T10:00:00', { distance_m: 7000 }),
      ],
      '2026-11-08',
      '2026-12-07',
      '2026-12-07',
    );
    expect(s.weekly).toBe(true);
    expect(s.bars.map((b) => b.label)).toEqual([
      '2 nov',
      '9 nov',
      '16 nov',
      '23 nov',
      '30 nov',
      '7 dic',
    ]);
    expect(s.bars.map((b) => b.meters)).toEqual([5000, 0, 0, 0, 50000, 7000]);
    expect(s.bars.map((b) => b.current)).toEqual([false, false, false, false, false, true]);
    expect(s.count).toBe(4);
  });

  it('lists the time per sport, longest first, without sports that have none', () => {
    const s = summarizeTraining(
      [
        ride('2026-12-02T09:00:00', { sport: 'running', duration_s: 1800 }),
        ride('2026-12-03T09:00:00', { sport: 'cycling', duration_s: 7200 }),
        ride('2026-12-04T09:00:00', { sport: 'walking', duration_s: null }),
        ride('2026-12-05T09:00:00', { sport: 'running', duration_s: 1800 }),
      ],
      WEEK.from,
      WEEK.to,
      WEEK.today,
    );
    expect(s.bySport).toEqual([
      { sport: 'cycling', seconds: 7200, percent: 100 },
      { sport: 'running', seconds: 3600, percent: 50 },
    ]);
  });

  it('gives zeros and no NaN without activities', () => {
    const s = summarizeTraining([], WEEK.from, WEEK.to, WEEK.today);
    expect([s.distanceM, s.elevationM, s.durationS, s.count, s.activeDays]).toEqual([
      0, 0, 0, 0, 0,
    ]);
    expect(s.bars.every((b) => b.meters === 0)).toBe(true);
    expect(s.bySport).toEqual([]);
  });
});

describe('training formats', () => {
  it('writes kilometres whole, with one decimal under 10 km', () => {
    expect(formatKm(154321)).toBe('154 km');
    expect(formatKm(1234000)).toBe('1.234 km');
    expect(formatKm(8450)).toBe('8,5 km');
    expect(formatKm(0)).toBe('0 km');
  });

  it('writes metres with a thousands separator', () => {
    expect(formatMeters(2340)).toBe('2.340 m');
    expect(formatMeters(87.6)).toBe('88 m');
  });
});
