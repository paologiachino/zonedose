import { measured, placeConditions } from '../../../testing/routes';
import { byStation, placeTitle } from './conditions.format';
import type { CurrentValue, PlaceConditions } from './routes.service';

/** 16:30 in Italy. */
const NOW = new Date('2026-12-24T15:30:00Z');
const AT_15 = '2026-12-24T14:00:00Z';
const OTHER = {
  station: { id: 2, name: 'Farther', elevation_m: 460 },
  distance_km: 9,
  elevation_difference_m: -120,
};

const value = (v: number, changes: Partial<CurrentValue> = {}): CurrentValue => ({
  ...measured(),
  value: v,
  measured_at: AT_15,
  ...changes,
});
const period = (changes: object = {}) => ({
  ...measured(),
  hours: 24,
  first_measured_at: '2026-12-23T15:00:00Z',
  last_measured_at: AT_15,
  ...changes,
});
const place = (
  current: Partial<PlaceConditions['current']>,
  day: Partial<PlaceConditions['last_24_hours']> = {},
  threeDays: Partial<PlaceConditions['last_72_hours']> = {},
): PlaceConditions => {
  const none = placeConditions();
  return {
    ...none,
    current: { ...none.current, ...current },
    last_24_hours: { ...none.last_24_hours, ...day },
    last_72_hours: { ...none.last_72_hours, ...threeDays },
  };
};
const only = (p: PlaceConditions) => {
  const reports = byStation(p, NOW);
  expect(reports).toHaveLength(1);
  return reports[0];
};
const current = (c: Partial<PlaceConditions['current']>) => only(place(c)).current;

describe('placeTitle', () => {
  it.each([
    [['start'], 0, 580, 'Partenza · 580 m'],
    [['highest'], 38_200, 2469, 'Punto più alto · km 38,2 · 2469 m'],
    [['finish'], 84_200, 1200, 'Arrivo · 1200 m'],
    [['start', 'finish'], 0, 580, 'Partenza e arrivo · 580 m'],
    [['highest', 'finish'], 20_000, 2469, 'Arrivo e punto più alto · 2469 m'],
    [['start', 'highest', 'finish'], 0, 580, 'Partenza, arrivo e punto più alto · 580 m'],
    [['finish'], 84_200, null, 'Arrivo'],
  ] as const)('%s at %d m from the start, %s m high', (roles, from_start_m, elevation_m, title) => {
    expect(placeTitle(placeConditions({ roles: [...roles], from_start_m, elevation_m }))).toBe(
      title,
    );
  });
});

describe('byStation', () => {
  it('has nothing where nothing was measured', () => {
    expect(byStation(placeConditions(), NOW)).toEqual([]);
  });

  it('puts together what one station measured', () => {
    const report = only(
      place(
        {
          temperature: value(4.2),
          snow_depth: value(84),
          wind_speed: value(1.7),
          wind_direction: value(315),
          humidity: value(71),
        },
        {
          temperature: { ...period(), min: -1.2, max: 6.4 },
          precipitation: { ...period(), total: 3.4 },
          snow_depth_change: { ...period(), value: 12 },
        },
        { precipitation: { ...period({ hours: 72 }), total: 20.6 } },
      ),
    );
    expect(report).toEqual({
      id: 1,
      name: 'Synthetic station',
      where: 'a 2,1 km, 30 m più in alto',
      current: ['4,2 °C · neve 84 cm · vento 6 km/h da NO · alle 15:00'],
      day: ['Ultime 24 ore: da -1,2 a 6,4 °C · precipitazioni 3,4 mm · neve +12 cm'],
      more: ['Umidità 71% · alle 15:00', 'Ultime 72 ore: precipitazioni 20,6 mm'],
    });
  });

  it('keeps each station with its own values, the nearest first', () => {
    const reports = byStation(
      place(
        { temperature: value(4, OTHER), snow_depth: value(10) },
        { precipitation: { ...period(OTHER), total: 1 } },
      ),
      NOW,
    );
    expect(reports.map((r) => [r.name, r.where, r.current, r.day])).toEqual([
      ['Synthetic station', 'a 2,1 km, 30 m più in alto', ['Neve 10 cm · alle 15:00'], []],
      [
        'Farther',
        'a 9 km, 120 m più in basso',
        ['4 °C · alle 15:00'],
        ['Ultime 24 ore: precipitazioni 1 mm'],
      ],
    ]);
  });

  it('writes zeros: they are measurements', () => {
    const report = only(
      place(
        { temperature: value(-0.04), snow_depth: value(0), humidity: value(0) },
        {
          temperature: { ...period(), min: -0.04, max: 0.04 },
          precipitation: { ...period(), total: 0 },
          snow_depth_change: { ...period(), value: 0 },
        },
      ),
    );
    expect(report.current).toEqual(['0 °C · neve 0 cm · alle 15:00']);
    expect(report.day).toEqual(['Ultime 24 ore: 0 °C · precipitazioni 0 mm · neve invariata']);
    expect(report.more).toEqual(['Umidità 0% · alle 15:00']);
  });

  it('says less snow with its sign', () => {
    const p = place({}, { snow_depth_change: { ...period(), value: -8 } });
    expect(only(p).day).toEqual(['Ultime 24 ore: neve -8 cm']);
  });

  it('writes the wind as people say it', () => {
    const at = (speed: number, direction: number) =>
      current({ wind_speed: value(speed), wind_direction: value(direction) })[0];
    expect(at(1.7, 0)).toBe('Vento 6 km/h da N · alle 15:00');
    expect(at(1.7, 359)).toBe('Vento 6 km/h da N · alle 15:00');
    expect(at(1.7, 270)).toBe('Vento 6 km/h da O · alle 15:00');
    // A direction without wind means nothing
    expect(at(0, 315)).toBe('Vento assente · alle 15:00');
    expect(current({ wind_speed: value(1.7) })[0]).toBe('Vento 6 km/h · alle 15:00');
    expect(current({ wind_direction: value(90) })[0]).toBe('Vento da E · alle 15:00');
  });

  it('never joins the speed and the direction of two stations or two hours', () => {
    const speed = value(1.7);
    const reports = byStation(place({ wind_speed: speed, wind_direction: value(90, OTHER) }), NOW);
    expect(reports.map((r) => r.current)).toEqual([
      ['Vento 6 km/h · alle 15:00'],
      ['Vento da E · alle 15:00'],
    ]);
    const earlier = value(90, { measured_at: '2026-12-24T13:00:00Z' });
    expect(current({ wind_speed: speed, wind_direction: earlier })).toEqual([
      'Vento 6 km/h · alle 15:00',
      'Vento da E · alle 14:00',
    ]);
  });

  it('gives the hour of each value, in Italian time, with the day when it is not today', () => {
    const at = (measured_at: string, now: string) =>
      byStation(place({ temperature: value(4, { measured_at }) }), new Date(now))[0].current[0];
    expect(at('2026-12-24T00:00:00Z', '2026-12-24T02:00:00Z')).toBe("4 °C · all'1:00");
    expect(at('2026-12-23T22:00:00Z', '2026-12-23T23:30:00Z')).toBe('4 °C · ieri alle 23:00');
    expect(at('2026-12-23T23:00:00Z', '2026-12-23T23:30:00Z')).toBe('4 °C · alle 0:00');
    expect(at('2026-07-01T13:00:00Z', '2026-07-01T13:30:00Z')).toBe('4 °C · alle 15:00');
  });

  it('says until when a period was measured, if it stopped over 6 hours ago', () => {
    const until = (last_measured_at: string) =>
      only(place({}, { precipitation: { ...period({ last_measured_at }), total: 2 } })).day[0];
    // The stations are read every 4 hours, and their last hours come late
    expect(until('2026-12-24T09:30:00Z')).toBe('Ultime 24 ore: precipitazioni 2 mm');
    expect(until('2026-12-24T09:00:00Z')).toBe(
      'Ultime 24 ore: precipitazioni 2 mm (fino alle 10:00)',
    );
    expect(until('2026-12-24T00:00:00Z')).toBe(
      "Ultime 24 ore: precipitazioni 2 mm (fino all'1:00)",
    );
    expect(until('2026-12-23T22:00:00Z')).toBe(
      'Ultime 24 ore: precipitazioni 2 mm (fino a ieri alle 23:00)',
    );
    expect(until('2026-12-22T22:00:00Z')).toBe(
      'Ultime 24 ore: precipitazioni 2 mm (fino al 22/12 alle 23:00)',
    );
  });

  it('says on how many hours a period was measured, but not for those after its last value', () => {
    const day = (hours: number, last_measured_at = AT_15) => {
      const measuredFor = period({ hours, last_measured_at });
      return only(
        place(
          {},
          {
            temperature: { ...measuredFor, min: 3, max: 6 },
            precipitation: { ...measuredFor, total: 2 },
          },
        ),
      ).day;
    };
    const whole = ['Ultime 24 ore: da 3 a 6 °C · precipitazioni 2 mm'];
    // One hour is still to come, two are missing
    expect(day(21)).toEqual(whole);
    expect(day(20)).toEqual([
      'Ultime 24 ore: da 3 a 6 °C · precipitazioni 2 mm (misurate 20 ore su 24)',
    ]);
    // Just before the next reading: five hours still to come, then also a hole
    expect(day(19, '2026-12-24T10:00:00Z')).toEqual(whole);
    expect(day(16, '2026-12-24T10:00:00Z')).toEqual([
      'Ultime 24 ore: da 3 a 6 °C · precipitazioni 2 mm (misurate 16 ore su 24)',
    ]);
    expect(day(14, '2026-12-24T08:00:00Z')).toEqual([
      'Ultime 24 ore: da 3 a 6 °C · precipitazioni 2 mm (misurate 14 ore su 24, fino alle 9:00)',
    ]);
    const threeDays = (hours: number) =>
      only(place({}, {}, { precipitation: { ...period({ hours }), total: 5 } })).more;
    expect(threeDays(69)).toEqual(['Ultime 72 ore: precipitazioni 5 mm']);
    expect(threeDays(68)).toEqual(['Ultime 72 ore: precipitazioni 5 mm (misurate 68 ore su 72)']);
  });

  it('does not round a frost away', () => {
    const p = place({}, { temperature: { ...period(), min: -0.4, max: 5.4 } });
    expect(only(p).day).toEqual(['Ultime 24 ore: da -0,4 a 5,4 °C']);
  });

  it('has the precipitation of one hour with the rest', () => {
    expect(only(place({ precipitation: value(0.4) })).more).toEqual([
      "Precipitazioni 0,4 mm in un'ora · alle 15:00",
    ]);
    expect(only(place({ humidity: value(71), precipitation: value(0) })).more).toEqual([
      "Umidità 71% · precipitazioni 0 mm in un'ora · alle 15:00",
    ]);
  });

  it.each([
    ['2026-12-08T22:00:00Z', "all'8/12"],
    ['2026-12-11T22:00:00Z', "all'11/12"],
    ['2026-12-18T22:00:00Z', 'al 18/12'],
  ])('writes the day of %s as %s', (last_measured_at, day) => {
    const p = place(
      {},
      {},
      { precipitation: { ...period({ hours: 72, last_measured_at }), total: 2 } },
    );
    expect(only(p).more).toEqual([`Ultime 72 ore: precipitazioni 2 mm (fino ${day} alle 23:00)`]);
  });

  it('says how high the station is when the height of the place is not known', () => {
    const p = (elevation_m: number | null) =>
      place({
        temperature: value(-9, {
          elevation_difference_m: null,
          station: { id: 1, name: 'High', elevation_m },
        }),
      });
    expect(only(p(2900)).where).toBe('a 2,1 km, a quota 2900 m');
    expect(only(p(null)).where).toBe('a 2,1 km');
  });

  it.each([
    [0, 0, 'a meno di 100 m'],
    [0.8, 9, 'a 800 m'],
    [12, -10, 'a 12 km, 10 m più in basso'],
  ])('is %s km away and %s m higher', (distance_km, elevation_difference_m, where) => {
    const p = place({ temperature: value(1, { distance_km, elevation_difference_m }) });
    expect(only(p).where).toBe(where);
  });
});
