import { measured, placeConditions, weatherStations } from '../../../testing/routes';
import { placeReport, placeTitle, stationsOf, stationsOnMap } from './conditions.format';
import type { CurrentValue, PlaceConditions } from './routes.service';

/** 16:30 in Italy. */
const NOW = new Date('2026-12-24T15:30:00Z');
const AT_15 = '2026-12-24T14:00:00Z';
const OTHER = {
  station: { id: 2, name: 'Farther', elevation_m: 460, latitude: null, longitude: null },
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
/** "Neve 84 cm", with what there is to know of it in brackets. */
const said = (p: PlaceConditions, now = NOW) =>
  placeReport(p, now).rows.map(
    ({ label, value: v, note }) => `${label} ${v}${note ? ` (${note})` : ''}`,
  );
const station = (p: PlaceConditions, now = NOW) => placeReport(p, now).stations[0];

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
    const { name, detail } = placeTitle(
      placeConditions({ roles: [...roles], from_start_m, elevation_m }),
    );
    expect([name, detail].filter((t) => t).join(' · ')).toBe(title);
  });
});

describe('placeReport', () => {
  it('has nothing where nothing was measured', () => {
    expect(placeReport(placeConditions(), NOW)).toEqual({
      name: 'Partenza',
      detail: '580 m',
      rows: [],
      stations: [],
    });
  });

  it('says each value by itself, the less asked for last', () => {
    const p = place(
      {
        temperature: value(4.2),
        snow_depth: value(84),
        wind_speed: value(1.7),
        wind_direction: value(315),
        humidity: value(71),
        precipitation: value(0.4),
      },
      {
        temperature: { ...period(), min: -1.2, max: 6.4 },
        precipitation: { ...period(), total: 3.4 },
        snow_depth_change: { ...period(), value: 12 },
      },
      { precipitation: { ...period({ hours: 72 }), total: 20.6 } },
    );
    expect(said(p)).toEqual([
      'Temperatura 4,2 °C',
      'Neve 84 cm',
      'Vento 6 km/h da NO',
      'Temperatura 24 ore da -1,2 a 6,4 °C',
      'Precipitazioni 24 ore 3,4 mm',
      'Neve 24 ore +12 cm',
      'Umidità 71%',
      'Precipitazioni 1 ora 0,4 mm',
      'Precipitazioni 72 ore 20,6 mm',
    ]);
    expect(placeReport(p, NOW).rows.map((row) => row.more)).toEqual([
      ...Array(6).fill(false),
      ...Array(3).fill(true),
    ]);
    expect(placeReport(p, NOW).stations).toEqual([
      {
        id: 1,
        name: 'Synthetic station',
        where: 'a 2,1 km, 30 m più in alto',
        measured: 'alle 15:00',
      },
    ]);
  });

  it('keeps the station of each value, the nearest first', () => {
    const report = placeReport(
      place(
        { temperature: value(4, OTHER), snow_depth: value(10) },
        { precipitation: { ...period(OTHER), total: 1 } },
      ),
      NOW,
    );
    expect(report.rows.map((r) => [r.kind, r.station])).toEqual([
      ['temperature', 2],
      ['snow', 1],
      ['precipitation_24', 2],
    ]);
    expect(report.stations.map((s) => [s.name, s.where])).toEqual([
      ['Synthetic station', 'a 2,1 km, 30 m più in alto'],
      ['Farther', 'a 9 km, 120 m più in basso'],
    ]);
  });

  it('gives a station the hour of its last value, and the earlier ones their own', () => {
    const p = place({
      temperature: value(4, { measured_at: '2026-12-24T13:00:00Z' }),
      snow_depth: value(10),
      wind_speed: value(2, { ...OTHER, measured_at: '2026-12-24T12:00:00Z' }),
    });
    expect(said(p)).toEqual(['Temperatura 4 °C (alle 14:00)', 'Neve 10 cm', 'Vento 7 km/h']);
    expect(placeReport(p, NOW).stations.map((s) => s.measured)).toEqual([
      'alle 15:00',
      'alle 13:00',
    ]);
  });

  it('gives no hour to a station that has only periods', () => {
    expect(station(place({}, { precipitation: { ...period(), total: 1 } })).measured).toBe('');
  });

  it('writes zeros: they are measurements', () => {
    const p = place(
      { temperature: value(-0.04), snow_depth: value(0), humidity: value(0) },
      {
        temperature: { ...period(), min: -0.04, max: 0.04 },
        precipitation: { ...period(), total: 0 },
        snow_depth_change: { ...period(), value: 0 },
      },
    );
    expect(said(p)).toEqual([
      'Temperatura 0 °C',
      'Neve 0 cm',
      'Temperatura 24 ore 0 °C',
      'Precipitazioni 24 ore 0 mm',
      'Neve 24 ore invariata',
      'Umidità 0%',
    ]);
  });

  it('says less snow with its sign, and does not round a frost away', () => {
    const p = place(
      {},
      {
        temperature: { ...period(), min: -0.4, max: 5.4 },
        snow_depth_change: { ...period(), value: -8 },
      },
    );
    expect(said(p)).toEqual(['Temperatura 24 ore da -0,4 a 5,4 °C', 'Neve 24 ore -8 cm']);
  });

  it('writes the wind as people say it', () => {
    const at = (speed: number, direction: number) =>
      said(place({ wind_speed: value(speed), wind_direction: value(direction) }));
    expect(at(1.7, 0)).toEqual(['Vento 6 km/h da N']);
    expect(at(1.7, 359)).toEqual(['Vento 6 km/h da N']);
    expect(at(1.7, 270)).toEqual(['Vento 6 km/h da O']);
    // A direction without wind means nothing
    expect(at(0, 315)).toEqual(['Vento assente']);
    expect(said(place({ wind_speed: value(1.7) }))).toEqual(['Vento 6 km/h']);
    expect(said(place({ wind_direction: value(90) }))).toEqual(['Direzione del vento da E']);
  });

  it('never joins the speed and the direction of two stations or two hours', () => {
    const speed = value(1.7);
    expect(said(place({ wind_speed: speed, wind_direction: value(90, OTHER) }))).toEqual([
      'Vento 6 km/h',
      'Direzione del vento da E',
    ]);
    const earlier = value(90, { measured_at: '2026-12-24T13:00:00Z' });
    expect(said(place({ wind_speed: speed, wind_direction: earlier }))).toEqual([
      'Vento 6 km/h',
      'Direzione del vento da E (alle 14:00)',
    ]);
  });

  it('gives the hour in Italian time, with the day when it is not today', () => {
    const at = (measured_at: string, now: string) =>
      station(place({ temperature: value(4, { measured_at }) }), new Date(now)).measured;
    expect(at('2026-12-24T00:00:00Z', '2026-12-24T02:00:00Z')).toBe("all'1:00");
    expect(at('2026-12-23T22:00:00Z', '2026-12-23T23:30:00Z')).toBe('ieri alle 23:00');
    expect(at('2026-12-23T23:00:00Z', '2026-12-23T23:30:00Z')).toBe('alle 0:00');
    expect(at('2026-07-01T13:00:00Z', '2026-07-01T13:30:00Z')).toBe('alle 15:00');
  });

  const note = (p: PlaceConditions) => placeReport(p, NOW).rows[0].note;

  it.each([
    // The stations are read every 4 hours, and their last hours come late
    ['2026-12-24T09:30:00Z', ''],
    ['2026-12-24T09:00:00Z', 'fino alle 10:00'],
    ['2026-12-24T00:00:00Z', "fino all'1:00"],
    ['2026-12-23T22:00:00Z', 'fino a ieri alle 23:00'],
    ['2026-12-22T22:00:00Z', 'fino al 22/12 alle 23:00'],
    ['2026-12-11T22:00:00Z', "fino all'11/12 alle 23:00"],
    ['2026-12-08T22:00:00Z', "fino all'8/12 alle 23:00"],
  ])('says until when a period was measured: %s', (last_measured_at, text) => {
    expect(note(place({}, { precipitation: { ...period({ last_measured_at }), total: 2 } }))).toBe(
      text,
    );
  });

  it('says on how many hours a period was measured, but not for those after its last value', () => {
    const day = (hours: number, last_measured_at = AT_15) =>
      note(place({}, { precipitation: { ...period({ hours, last_measured_at }), total: 2 } }));
    // One hour is still to come, two are missing
    expect(day(21)).toBe('');
    expect(day(20)).toBe('misurate 20 ore su 24');
    // Just before the next reading: five hours still to come, then also a hole
    expect(day(19, '2026-12-24T10:00:00Z')).toBe('');
    expect(day(16, '2026-12-24T10:00:00Z')).toBe('misurate 16 ore su 24');
    expect(day(14, '2026-12-24T08:00:00Z')).toBe('misurate 14 ore su 24, fino alle 9:00');
    const threeDays = (hours: number) =>
      note(place({}, {}, { precipitation: { ...period({ hours }), total: 5 } }));
    expect(threeDays(69)).toBe('');
    expect(threeDays(68)).toBe('misurate 68 ore su 72');
  });

  it('says how high the station is when the height of the place is not known', () => {
    const p = (elevation_m: number | null) =>
      place({
        temperature: value(-9, {
          elevation_difference_m: null,
          station: { ...measured().station, elevation_m },
        }),
      });
    expect(station(p(2900)).where).toBe('a 2,1 km, a quota 2900 m');
    expect(station(p(null)).where).toBe('a 2,1 km');
  });

  it.each([
    [0, 0, 'a meno di 100 m'],
    [0.8, 9, 'a 800 m'],
    [12, -10, 'a 12 km, 10 m più in basso'],
  ])('is %s km away and %s m higher', (distance_km, elevation_difference_m, where) => {
    const p = place({ temperature: value(1, { distance_km, elevation_difference_m }) });
    expect(station(p).where).toBe(where);
  });
});

describe('stationsOnMap', () => {
  const at = (name: string, v: number, hour = AT_15) => ({ name, value: v, at: hour });
  const words = (rows: { label: string; value: string; note: string }[]) =>
    rows.map(({ label, value: v, note }) => `${label} ${v}${note ? ` (${note})` : ''}`);

  it('says what a station far from any route measures, and how high it is', () => {
    const { stations } = weatherStations({
      values: [
        at('temperature', -3.5),
        at('snow_depth', 84),
        at('wind_speed', 5),
        at('wind_direction', 0),
        at('humidity', 71),
        at('precipitation', 0, '2026-12-24T12:00:00Z'),
      ],
      precipitation_24_hours: { total: 1.2, hours: 14 },
      snow_change_24_hours: 4,
      snow_change_72_hours: -3,
    });
    const [only] = stationsOnMap([], stations, NOW);
    expect(only).toMatchObject({
      id: 5,
      name: 'Far station',
      at: [7.6, 45.9],
      near: ['A quota 1850 m'],
      measured: 'alle 15:00',
    });
    expect(words(only.rows)).toEqual([
      'Temperatura -3,5 °C',
      'Neve 84 cm',
      'Vento 18 km/h da N',
      'Precipitazioni 24 ore 1,2 mm (misurate 14 ore su 24)',
      'Neve 24 ore +4 cm',
    ]);
  });

  it('does not call missing the hours after the last reading', () => {
    const { stations } = weatherStations({
      elevation_m: null,
      values: [at('precipitation', 0, '2026-12-24T11:00:00Z')],
      precipitation_24_hours: { total: 0, hours: 20 },
    });
    const [only] = stationsOnMap([], stations, NOW);
    expect(only.near).toEqual([]);
    expect(words(only.rows)).toEqual(['Precipitazioni 24 ore 0 mm']);
  });

  it('has those near the route first, with the rest of what they measure', () => {
    const near = stationsOf([place({ snow_depth: value(10) })], NOW);
    const { stations } = weatherStations(
      {},
      { id: 1, values: [at('temperature', 2), at('snow_depth', 99)] },
    );
    const all = stationsOnMap(near, stations, NOW);
    expect(all.map((s) => s.id)).toEqual([1, 5]);
    expect(all[0].near).toEqual(['Partenza: a 2,1 km, 30 m più in alto']);
    expect(words(all[0].rows)).toEqual(['Temperatura 2 °C', 'Neve 10 cm']);
    // Those near the route do without the others
    expect(stationsOnMap(near, [], NOW)).toEqual(near);
  });
});

describe('stationsOf', () => {
  it('has the stations in order along the route, each once, with all it says', () => {
    const start = place({ temperature: value(4), humidity: value(71) });
    const finish = {
      ...place({ temperature: value(4), snow_depth: value(10), wind_speed: value(2, OTHER) }),
      roles: ['finish' as const],
    };
    const stations = stationsOf([start, finish], NOW);
    expect(stations.map((s) => [s.id, s.at])).toEqual([
      [1, [7.27, 45.51]],
      // An older service does not say where it is
      [2, null],
    ]);
    expect(stations[0].near).toEqual([
      'Partenza: a 2,1 km, 30 m più in alto',
      'Arrivo: a 2,1 km, 30 m più in alto',
    ]);
    expect(stations[0].rows.map((r) => r.kind)).toEqual(['temperature', 'snow']);
    expect(stations[0].measured).toBe('alle 15:00');
  });

  it('puts last the stations with only the values shown when asked for', () => {
    const p = place({ humidity: value(71), temperature: value(4, OTHER) });
    const stations = stationsOf([p], NOW);
    expect(stations.map((s) => s.id)).toEqual([2, 1]);
    expect(stations[1].rows.map((r) => r.kind)).toEqual(['humidity']);
  });

  it('gives a value its hour also when another place has a later one', () => {
    const earlier = value(4, { measured_at: '2026-12-24T13:00:00Z' });
    const [only] = stationsOf(
      [place({ temperature: earlier }), place({ snow_depth: value(10) })],
      NOW,
    );
    expect(only.measured).toBe('alle 15:00');
    expect(only.rows.map((r) => r.note)).toEqual(['alle 14:00', '']);
  });
});
