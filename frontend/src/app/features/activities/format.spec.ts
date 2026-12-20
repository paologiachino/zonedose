import { GarminTrack } from '../garmin/garmin.service';
import { toFilter } from './activities';
import {
  activityTypeLabel,
  average,
  formatDistance,
  formatDuration,
  formatPace,
  formatPaceFromSpeed,
  formatSpan,
  formatSpeed,
  effectColours,
  HR_ZONE_COLOURS,
  POWER_ZONE_COLOURS,
  sampleIndexes,
  trackCharts,
  trackLength,
  trainingEffectLabel,
  zoneBarsOption,
  zones,
  zonesLabel,
} from './format';
import { elevationProfile } from './elevation';
import { HR_ZONE_RAMP, MUTED, NAVY, POWER_ZONE_RAMP } from '../../shared/charts/palette';

/** A synthetic track of four points, one every 10 s, about 33 m apart. */
const TRACK: GarminTrack = {
  activity_id: 1,
  started_at: '2026-11-01T06:30:00Z',
  coordinates: [
    [7.68, 45.07],
    [7.6803, 45.0703],
    [7.6806, 45.0706],
    [7.6809, 45.0709],
  ],
  seconds: [0, 10, 20, 30],
  altitude_m: [240, 241, null, 243],
  heart_rate: [140, 145, 150, 155],
  distance_m: [0, 33, 66, 100],
  speed_mps: [3.3, 3.3, 0.5, 3.4],
  power_w: [null, null, null, null],
  cadence_rpm: [85, 86, 0, 87.5],
};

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
    expect(activityTypeLabel('skate_skiing_ws')).toBe('Sci di fondo, pattinato');
    expect(activityTypeLabel('gravel_cycling')).toBe('Gravel');
    expect(activityTypeLabel('enduro_mtb')).toBe('Enduro');
    expect(activityTypeLabel('e_enduro_mtb')).toBe('E-enduro');
    expect(activityTypeLabel('inline_skating')).toBe('Pattinaggio in linea');
    expect(activityTypeLabel('paddelball')).toBe('Padel');
    expect(activityTypeLabel('padelball')).toBe('Padel');
    expect(activityTypeLabel('volleyball')).toBe('Pallavolo');
    expect(activityTypeLabel('resort_skiing_snowboarding_ws')).toBe('Sci alpino e snowboard');
    expect(activityTypeLabel(null)).toBe('Attività');
  });

  it('names a type the same with and without the suffix Garmin adds to its newer keys', () => {
    expect(activityTypeLabel('kayaking')).toBe('Kayak');
    expect(activityTypeLabel('kayaking_v2')).toBe('Kayak');
    expect(activityTypeLabel('snow_shoe_ws')).toBe('Ciaspole');
  });

  it('shows a type it does not know as Garmin writes it, without underscores', () => {
    expect(activityTypeLabel('synthetic_new_sport')).toBe('synthetic new sport');
    expect(activityTypeLabel('synthetic_new_sport_v2')).toBe('synthetic new sport');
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

  it('writes speed in km/h and pace from a speed', () => {
    expect(formatSpeed(3.33)).toBe('12,0 km/h');
    expect(formatSpeed(null)).toBe('—');
    expect(formatPaceFromSpeed(3.3333333)).toBe('5:00 /km');
    expect(formatPaceFromSpeed(0)).toBe('—');
  });

  it('names Training Effect benefits and power curve spans in Italian', () => {
    expect(trainingEffectLabel('LACTATE_THRESHOLD')).toBe('Soglia del lattato');
    expect(trainingEffectLabel('SOMETHING_NEW')).toBe('something new');
    expect(trainingEffectLabel(null)).toBe('—');
    expect([5, 60, 1200, 3600].map(formatSpan)).toEqual(['5 s', '1 min', '20 min', '1 h']);
  });

  it('turns seconds in zone into shares, and nothing into null', () => {
    expect(zones([300, 900, null, 300, 0])).toEqual([
      { zone: 1, seconds: 300, percent: 20 },
      { zone: 2, seconds: 900, percent: 60 },
      { zone: 3, seconds: 0, percent: 0 },
      { zone: 4, seconds: 300, percent: 20 },
      { zone: 5, seconds: 0, percent: 0 },
    ]);
    expect(zones([null, null])).toBeNull();
    expect(zones(null)).toBeNull();
  });

  it('samples long tracks evenly, keeping the first and last point', () => {
    expect(sampleIndexes(5, 10)).toEqual([0, 1, 2, 3, 4]);
    expect(sampleIndexes(101, 5)).toEqual([0, 25, 50, 75, 100]);
  });

  it('charts a run by distance: pace without the stops, cadence in steps, no empty power', () => {
    const { axis, series } = trackCharts(TRACK, 'running');

    expect(axis.label).toBe('km');
    expect(axis.values).toEqual([0, 0.033, 0.066, 0.1]);
    expect(series.map((s) => s.key)).toEqual(['heart_rate', 'pace', 'cadence', 'altitude']);
    const pace = series.find((s) => s.key === 'pace')!;
    expect(pace.inverted).toBe(true);
    expect(pace.values[2]).toBeNull(); // 0.5 m/s: standing more than moving
    expect(pace.format(300)).toBe('5:00 /km');
    expect(series.find((s) => s.key === 'cadence')!.values).toEqual([170, 172, 0, 175]);
  });

  it('charts a ride by time when the watch gave no distance, with speed and cadence in rpm', () => {
    const ride = { ...TRACK, distance_m: [0, null, 66, 100] };
    const { axis, series } = trackCharts(ride, 'cycling');

    expect(axis.label).toBe('min');
    expect(axis.format(axis.values.at(-1)!)).toBe('0:30');
    expect(series.find((s) => s.key === 'speed')!.values[0]).toBeCloseTo(11.88);
    expect(series.find((s) => s.key === 'cadence')!.format(85)).toBe('85 rpm');
  });

  it('turns the chosen period into dates counted back from today', () => {
    const today = new Date(2026, 11, 7);
    const none = { q: '', sport: '' as const, type: '', period: '' as const, from: '', to: '' };

    expect(toFilter(none, today)).toEqual({});
    expect(toFilter({ ...none, q: '  lungo ', sport: 'running', period: '7d' }, today)).toEqual({
      q: 'lungo',
      sport: 'running',
      from: '2026-12-01',
    });
    expect(toFilter({ ...none, period: 'year' }, today)).toEqual({ from: '2026-01-01' });
    expect(
      toFilter({ ...none, period: 'custom', from: '2026-03-01', to: '2026-03-31' }, today),
    ).toEqual({ from: '2026-03-01', to: '2026-03-31' });
  });
});

/** The parts of a zone bars option the tests read. */
interface ZoneBarsShape {
  yAxis: { data: string[]; inverse: boolean };
  series: {
    data: { value: number; itemStyle: { color: string }; label: { formatter: string } }[];
  }[];
}

describe('zone bars', () => {
  it('builds horizontal zone bars, Z1 on top, one colour per zone', () => {
    const o = zoneBarsOption(
      [
        { zone: 1, seconds: 600, percent: 20 },
        { zone: 2, seconds: 2400, percent: 80 },
      ],
      HR_ZONE_COLOURS,
    ) as unknown as ZoneBarsShape;
    expect(o.yAxis.data).toEqual(['Z1', 'Z2']);
    expect(o.yAxis.inverse).toBe(true);
    const bars = o.series[0].data;
    expect(bars.map((d) => d.value)).toEqual([20, 80]);
    expect(bars.map((d) => d.itemStyle.color)).toEqual(HR_ZONE_RAMP.slice(0, 2));
    expect(bars.map((d) => d.label.formatter)).toEqual(['10:00 · 20%', '40:00 · 80%']);
  });

  it('writes the zone labels in the theme navy', () => {
    const o = zoneBarsOption(
      [{ zone: 1, seconds: 600, percent: 100 }],
      HR_ZONE_COLOURS,
    ) as unknown as { series: { data: { label: { color: string } }[] }[] };
    expect(o.series[0].data[0].label.color).toBe(NAVY);
  });

  it('draws the zones in navy shades', () => {
    expect(HR_ZONE_COLOURS).toEqual(HR_ZONE_RAMP);
    expect(POWER_ZONE_COLOURS).toEqual(POWER_ZONE_RAMP);
  });

  it('describes the zones for screen readers', () => {
    expect(
      zonesLabel('Frequenza cardiaca', [
        { zone: 3, seconds: 1200, percent: 40 },
        { zone: 4, seconds: 60, percent: 2 },
      ]),
    ).toBe('Frequenza cardiaca: Z3 20:00 · 40%, Z4 1:00 · 2%');
  });
});

describe('trackCharts indexes', () => {
  it('samples the charts on the same points as the elevation profile', () => {
    const range = Array.from({ length: 1000 }, (_, i) => i);
    const t: GarminTrack = {
      ...TRACK,
      coordinates: range.map((i) => [7.68 + i * 0.0001, 45.07] as [number, number]),
      seconds: range,
      altitude_m: range.map((i) => i),
      heart_rate: range.map(() => 140),
      distance_m: range.map((i) => i * 10),
      speed_mps: range.map(() => 3),
      power_w: range.map(() => null),
      cadence_rpm: range.map(() => null),
    };
    expect(trackCharts(t, 'running').indexes).toEqual(elevationProfile(t)!.indexes);
  });
});

describe('effectColours', () => {
  it('colours each benefit, with readable text', () => {
    expect(effectColours('TEMPO')).toEqual({ background: '#E0A030', text: '#151b2c' });
    expect(effectColours('BASE')).toEqual({ background: '#66B2FF', text: '#151b2c' });
    expect(effectColours('VO2MAX')).toEqual({ background: '#CC0000', text: '#ffffff' });
    // White on this violet is about 3:1: too faint, so navy text
    expect(effectColours('SPEED')).toEqual({ background: '#B266FF', text: '#151b2c' });
    expect(effectColours('ANAEROBIC_CAPACITY').background).toBe('#B266FF');
  });

  it('falls back to a neutral colour for no benefit and unknown labels', () => {
    expect(effectColours('NO_BENEFIT')).toEqual({ background: '#475569', text: '#ffffff' });
    expect(effectColours('SOMETHING_NEW')).toEqual({ background: '#475569', text: '#ffffff' });
    expect(effectColours(null)).toEqual({ background: '#475569', text: '#ffffff' });
  });
});

describe('zoneBarsOption colours', () => {
  it('labels its axis in muted and outlines every bar in navy, with no grey track', () => {
    const o = zoneBarsOption(zones([60, 30])!, HR_ZONE_RAMP) as unknown as {
      yAxis: { axisLabel: { color: string } };
      series: { showBackground?: boolean; data: { itemStyle: object }[] }[];
    };
    expect(o.yAxis.axisLabel.color).toBe(MUTED);
    expect(o.series[0].showBackground).toBeFalsy();
    for (const bar of o.series[0].data) {
      expect(bar.itemStyle).toMatchObject({ borderColor: NAVY, borderWidth: 1 });
    }
  });
});
