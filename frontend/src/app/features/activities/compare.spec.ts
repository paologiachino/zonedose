import type { GarminActivityDetail, GarminTrack, Sport } from '../garmin/garmin.service';
import {
  compareContext,
  compareQuery,
  CompareRow,
  CompareSide,
  curveRows,
  orderPair,
  overlayCharts,
  rangeRows,
  summaryRows,
  tone,
  zoneRows,
} from './compare';

/** A synthetic activity detail: every figure null unless given. */
function detail(
  id: number,
  sport: Sport,
  fields: {
    start?: string;
    distance?: number | null;
    duration?: number | null;
    moving?: number | null;
    avgHr?: number | null;
    maxHr?: number | null;
    avgSpeed?: number | null;
    maxSpeed?: number | null;
    avgPower?: number | null;
    normPower?: number | null;
    curve?: { seconds: number; watts: number }[] | null;
  } = {},
): GarminActivityDetail {
  return {
    activity: {
      id,
      name: `Synthetic ${id}`,
      type: sport === 'cycling' ? 'road_biking' : 'running',
      sport,
      start_time: fields.start ?? '2026-11-01T07:00:00Z',
      duration_s: fields.duration ?? null,
      distance_m: fields.distance ?? null,
      elevation_gain_m: null,
      average_hr: fields.avgHr ?? null,
      max_hr: fields.maxHr ?? null,
      calories: null,
      start_lat: null,
      start_lon: null,
      has_track: false,
      visibility: 'private',
    },
    durations: { moving_s: fields.moving ?? null, elapsed_s: fields.duration ?? null },
    elevation: { loss_m: null, min_m: null, max_m: null },
    speed: {
      average_mps: fields.avgSpeed ?? null,
      max_mps: fields.maxSpeed ?? null,
      grade_adjusted_mps: null,
    },
    cadence: {
      run_average_spm: null,
      run_max_spm: null,
      bike_average_rpm: null,
      bike_max_rpm: null,
    },
    running_dynamics: {
      stride_length_cm: null,
      ground_contact_ms: null,
      vertical_oscillation_cm: null,
      vertical_ratio: null,
    },
    power: {
      average_w: fields.avgPower ?? null,
      max_w: null,
      normalized_w: fields.normPower ?? null,
      training_stress_score: null,
      intensity_factor: null,
      curve: fields.curve ?? null,
    },
    training: {
      aerobic_effect: null,
      anaerobic_effect: null,
      effect_label: null,
      load: null,
      vo2max: null,
    },
    hr_zones_s: null,
    power_zones_s: null,
    respiration_avg: null,
    body_battery_change: null,
  };
}

/** A synthetic track with the given heart rates, one point every 5 s. */
function track(id: number, heartRates: (number | null)[]): GarminTrack {
  return {
    activity_id: id,
    started_at: '2026-11-01T07:00:00Z',
    coordinates: heartRates.map((_, i) => [7.68 + i * 0.0001, 45.07]),
    seconds: heartRates.map((_, i) => i * 5),
    altitude_m: heartRates.map((_, i) => 240 + i),
    heart_rate: heartRates,
    distance_m: heartRates.map((_, i) => i * 10),
    speed_mps: heartRates.map(() => 2),
    power_w: heartRates.map(() => null),
    cadence_rpm: heartRates.map((_, i) => (i === 0 ? 0 : 85)),
  };
}

const side = (d: GarminActivityDetail, t: GarminTrack | null = null): CompareSide => ({
  detail: d,
  track: t,
});

const byKey = (rows: CompareRow[], key: string) => rows.find((r) => r.key === key);

const same = { sameSport: true, similarDistance: true, effortNotWorse: true };

describe('orderPair and compareQuery', () => {
  const older = { id: 1, start_time: '2026-10-01T07:00:00Z' };
  const newer = { id: 2, start_time: '2026-11-01T07:00:00Z' };

  it('puts the newer first whatever the argument order', () => {
    expect(orderPair(older, newer)).toEqual([newer, older]);
    expect(orderPair(newer, older)).toEqual([newer, older]);
  });

  it('gives a as the newer and b as the older', () => {
    expect(compareQuery(older, newer)).toEqual({ a: 2, b: 1 });
  });
});

describe('tone', () => {
  it('colours a shorter time only over a similar distance', () => {
    expect(tone('duration', 3000, 3100, same)).toBe('better');
    expect(tone('duration', 3200, 3100, same)).toBe('worse');
    expect(tone('duration', 3000, 3100, { ...same, similarDistance: false })).toBe('neutral');
  });

  it('reads speed, power and the power curve higher as better', () => {
    expect(tone('speed_avg', 8, 7.5, same)).toBe('better');
    expect(tone('power_np', 240, 230, same)).toBe('better');
    expect(tone('power_avg', 200, 230, same)).toBe('worse');
    expect(tone('curve', 300, 290, same)).toBe('better');
  });

  it('leaves the maximum speed and the best pace grey: one descent or sprint says little', () => {
    expect(tone('speed_max', 20, 15, same)).toBe('neutral');
    expect(tone('pace_max', 200, 230, same)).toBe('neutral');
  });

  it('reads a lower pace as faster, so better', () => {
    expect(tone('pace_avg', 290, 300, same)).toBe('better');
    expect(tone('pace_avg', 310, 300, same)).toBe('worse');
  });

  it('colours a lower average heart rate only when the effort is not worse', () => {
    expect(tone('hr_avg', 140, 150, same)).toBe('better');
    expect(tone('hr_avg', 140, 150, { ...same, effortNotWorse: false })).toBe('neutral');
    expect(tone('hr_avg', 155, 150, same)).toBe('neutral');
  });

  it('leaves alone what is not an improvement in itself', () => {
    for (const key of ['distance', 'elevation_gain', 'cadence_avg', 'alt_max', 'load']) {
      expect(tone(key, 10, 5, same)).toBe('neutral');
    }
  });

  it('colours nothing across sports, with a missing side or an equal value', () => {
    expect(tone('speed_avg', 8, 7, { ...same, sameSport: false })).toBe('neutral');
    expect(tone('speed_avg', null, 7, same)).toBe('neutral');
    expect(tone('speed_avg', 7, 7, same)).toBe('neutral');
  });
});

describe('compareContext', () => {
  it('compares the effort by power when both have it', () => {
    const a = detail(2, 'cycling', { avgPower: 200, avgSpeed: 7 });
    const b = detail(1, 'cycling', { avgPower: 202, avgSpeed: 9 });
    expect(compareContext(side(a), side(b)).effortNotWorse).toBe(true);
    const weaker = detail(2, 'cycling', { avgPower: 190, avgSpeed: 9 });
    expect(compareContext(side(weaker), side(b)).effortNotWorse).toBe(false);
  });

  it('compares the effort by speed when one has no power', () => {
    const a = detail(2, 'cycling', { avgPower: null, avgSpeed: 7.9 });
    const b = detail(1, 'cycling', { avgPower: 250, avgSpeed: 8 });
    expect(compareContext(side(a), side(b)).effortNotWorse).toBe(true);
    const slower = detail(2, 'cycling', { avgSpeed: 7 });
    expect(compareContext(side(slower), side(b)).effortNotWorse).toBe(false);
  });

  it('calls distances within 2 % similar', () => {
    const a = detail(2, 'running', { distance: 10_150 });
    const b = detail(1, 'running', { distance: 10_000 });
    expect(compareContext(side(a), side(b)).similarDistance).toBe(true);
    const longer = detail(2, 'running', { distance: 10_500 });
    expect(compareContext(side(longer), side(b)).similarDistance).toBe(false);
  });

  it('knows when the sports differ', () => {
    expect(compareContext(side(detail(2, 'running')), side(detail(1, 'cycling'))).sameSport).toBe(
      false,
    );
  });
});

describe('summaryRows', () => {
  it('gives the deltas a − b with the time coloured', () => {
    const a = detail(2, 'running', { distance: 10_000, duration: 3000, moving: 2950 });
    const b = detail(1, 'running', { distance: 10_000, duration: 3120, moving: 3000 });
    const duration = byKey(summaryRows(side(a), side(b)), 'duration');
    expect(duration).toMatchObject({ a: '50:00', b: '52:00', delta: '−2:00', tone: 'better' });
    expect(byKey(summaryRows(side(a), side(b)), 'distance')?.delta).toBe('0 m');
  });

  it('leaves out figures neither activity has', () => {
    const rows = summaryRows(side(detail(2, 'running')), side(detail(1, 'running')));
    expect(byKey(rows, 'calories')).toBeUndefined();
  });
});

describe('rangeRows', () => {
  it('takes the minimum heart rate from the track, ignoring zeros and gaps', () => {
    const a = side(detail(2, 'running', { avgHr: 150 }), track(2, [0, 120, null, 160]));
    const b = side(detail(1, 'running', { avgHr: 155 }), track(1, [130, 170]));
    expect(byKey(rangeRows(a, b), 'hr_min')).toMatchObject({
      a: '120 bpm',
      b: '130 bpm',
      delta: '−10 bpm',
    });
  });

  it('shows a dash without a track, never NaN', () => {
    const a = side(detail(2, 'running', { avgHr: 150, avgSpeed: 3 }), null);
    const b = side(detail(1, 'running', { avgHr: 155, avgSpeed: 3 }), track(1, [130, 170]));
    const rows = rangeRows(a, b);
    expect(byKey(rows, 'hr_min')).toMatchObject({ a: '—', delta: '—', tone: 'neutral' });
    expect(rows.some((r) => [r.a, r.b, r.delta].some((t) => t.includes('NaN')))).toBe(false);
  });

  it('gives no sign and no colour to a difference that rounds to nothing', () => {
    const a = side(detail(2, 'cycling', { avgSpeed: 3.301 }));
    const b = side(detail(1, 'cycling', { avgSpeed: 3.3 }));
    expect(byKey(rangeRows(a, b), 'speed_avg')).toMatchObject({
      delta: '0,0 km/h',
      tone: 'neutral',
    });
  });

  it('reads each side with its own sport: a ride is not doubled into steps', () => {
    const run = side(detail(2, 'running'), track(2, [140, 150]));
    const ride = side(detail(1, 'cycling'), track(1, [130, 140]));
    const cadence = byKey(rangeRows(run, ride), 'cadence_max')!;
    expect(cadence).toMatchObject({ a: '170 passi/min', b: '85 rpm', delta: '—' });
  });

  it('has no minimum speed or pace', () => {
    const a = side(detail(2, 'running', { avgSpeed: 3, maxSpeed: 4 }), track(2, [140]));
    const b = side(detail(1, 'running', { avgSpeed: 3, maxSpeed: 4 }), track(1, [140]));
    const keys = rangeRows(a, b).map((r) => r.key);
    expect(keys).toContain('pace_avg');
    expect(keys).not.toContain('pace_min');
    expect(keys).not.toContain('speed_min');
  });

  it('uses speed for cycling', () => {
    const a = side(detail(2, 'cycling', { avgSpeed: 8 }));
    const b = side(detail(1, 'cycling', { avgSpeed: 7.5 }));
    expect(byKey(rangeRows(a, b), 'speed_avg')).toMatchObject({
      a: '28,8 km/h',
      tone: 'better',
    });
  });
});

describe('zoneRows', () => {
  it('gives the time per zone with its delta', () => {
    expect(zoneRows([60, 120], [30, 180])).toEqual([
      { zone: 1, a: 60, b: 30, delta: 30 },
      { zone: 2, a: 120, b: 180, delta: -60 },
    ]);
  });

  it('counts a missing side as no time', () => {
    expect(zoneRows([60], null)).toEqual([{ zone: 1, a: 60, b: 0, delta: 60 }]);
  });

  it('is null when neither has zones or no time was counted', () => {
    expect(zoneRows(null, null)).toBeNull();
    expect(zoneRows([], [])).toBeNull();
    expect(zoneRows([0, 0], [null, 0])).toBeNull();
  });
});

describe('curveRows', () => {
  it('lines up the durations of both curves', () => {
    const a = detail(2, 'cycling', {
      curve: [
        { seconds: 5, watts: 600 },
        { seconds: 60, watts: 350 },
      ],
    });
    const b = detail(1, 'cycling', { curve: [{ seconds: 60, watts: 340 }] });
    expect(curveRows(side(a), side(b))).toEqual([
      { seconds: 5, a: 600, b: null, delta: null, tone: 'neutral' },
      { seconds: 60, a: 350, b: 340, delta: 10, tone: 'better' },
    ]);
  });
});

describe('overlayCharts', () => {
  it('draws both by time when one track lacks distance', () => {
    const a = side(detail(2, 'running'), track(2, [140, 150, 160]));
    const noDistance = { ...track(1, [130, 140]), distance_m: [null, null] };
    const charts = overlayCharts(a, side(detail(1, 'running'), noDistance));
    const hr = charts.find((c) => c.key === 'heart_rate')!;
    expect(hr.a.axis.label).toBe('min');
    expect(hr.b?.axis.label).toBe('min');
  });

  it('draws both by distance when both have it', () => {
    const a = side(detail(2, 'running'), track(2, [140, 150]));
    const b = side(detail(1, 'running'), track(1, [130, 140]));
    expect(overlayCharts(a, b)[0].a.axis.label).toBe('km');
  });

  it('keeps a measure present on one side only', () => {
    const withPower = { ...track(2, [140, 150]), power_w: [200, 210] };
    const charts = overlayCharts(
      side(detail(2, 'running'), withPower),
      side(detail(1, 'running'), track(1, [130, 140])),
    );
    const power = charts.find((c) => c.key === 'power')!;
    expect(power.a.series.values).toEqual([200, 210]);
    expect(power.b).toBeNull();
  });

  it('draws each side with its own sport', () => {
    const charts = overlayCharts(
      side(detail(2, 'running'), track(2, [140, 150])),
      side(detail(1, 'cycling'), track(1, [130, 140])),
    );
    const cadence = charts.find((c) => c.key === 'cadence')!;
    // The first point of the synthetic track has cadence 0
    expect(cadence.a.series.values).toEqual([0, 170]);
    expect(cadence.b?.series.values).toEqual([0, 85]);
  });

  it('is empty when the newer activity has no track', () => {
    expect(
      overlayCharts(side(detail(2, 'running')), side(detail(1, 'running'), track(1, [1]))),
    ).toEqual([]);
  });
});
