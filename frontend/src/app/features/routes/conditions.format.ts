/** The weather measured near a route in words, kept pure for the tests. */

import type {
  CurrentValue,
  LatestStation,
  Measured,
  MeasuredPeriod,
  PlaceConditions,
} from './routes.service';

/** What can be said of a place, in the order it is said. */
const LABELS = {
  temperature: 'Temperatura',
  snow: 'Neve',
  wind: 'Vento',
  wind_from: 'Direzione del vento',
  temperature_24: 'Temperatura 24 ore',
  precipitation_24: 'Precipitazioni 24 ore',
  snow_24: 'Neve 24 ore',
  // Less asked for: the rest is behind "Mostra di più"
  humidity: 'Umidità',
  precipitation_1: 'Precipitazioni 1 ora',
  temperature_72: 'Temperatura 72 ore',
  precipitation_72: 'Precipitazioni 72 ore',
  snow_72: 'Neve 72 ore',
} as const;
export type Kind = keyof typeof LABELS;
export const KINDS = Object.keys(LABELS) as Kind[];
const MORE = new Set<Kind>(KINDS.slice(KINDS.indexOf('humidity')));

/** One value of a place, with the station it comes from. */
export interface Row {
  kind: Kind;
  label: string;
  value: string;
  /** What there is to know of this value alone: its hour, if not its station's, or what is missing. */
  note: string;
  /** The hour of a value of now; null for a period. */
  measured_at: string | null;
  station: number;
  /** Shown only when asked for. */
  more: boolean;
}

export interface StationReport {
  id: number;
  name: string;
  /** How far from the place, and how much higher or lower. */
  where: string;
  /** "alle 15:00": the last hour of its values of now; empty when it has only those of a period. */
  measured: string;
}

/** A place of the route: its values, and the stations they come from, the nearest first. */
export interface PlaceReport {
  name: string;
  detail: string;
  rows: Row[];
  stations: StationReport[];
}

/** A station with everything it says, of the route if it is near one. */
export interface NearStation {
  id: number;
  name: string;
  /** Longitude and latitude; null when the service does not say them. */
  at: [number, number] | null;
  /** "Partenza: a 2,1 km, 30 m più in alto", for each place it is near; or else how high it is. */
  near: string[];
  measured: string;
  rows: Row[];
}

const HOUR_MS = 3_600_000;

/**
 * A period that ended before this is not about now any more: it says until when. The
 * stations are read every 4 hours, so just before a reading the last values are over 5 hours old.
 */
const STALE_MS = 6 * HOUR_MS;

/** So few hours without a measurement are not worth a word. */
const FEW_HOURS = 2;

/** Under this, a station is as high as the place. */
const SAME_HEIGHT_METERS = 10;

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

/** The stations are in Italy: their hours do not follow the clock of who reads. */
const IN_ITALY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Never "-0", which rounding can give. */
function decimal(value: number, digits = 0): string {
  const text = value.toLocaleString('it-IT', { maximumFractionDigits: digits });
  return text === '-0' ? '0' : text;
}

/** The values in words. */
const SAY = {
  temperature: (v: number) => `${decimal(v, 1)} °C`,
  snow: (v: number) => `${decimal(v)} cm`,
  humidity: (v: number) => `${decimal(v)}%`,
  precipitation: (v: number) => `${decimal(v, 1)} mm`,
  snowChange: (v: number) => {
    const change = decimal(v);
    // "0 cm" would read as no snow
    return change === '0' ? 'invariata' : `${v > 0 ? '+' : ''}${change} cm`;
  },
};

/** "Partenza e arrivo", "580 m": the distance only where the name does not say it. */
export function placeTitle(place: PlaceConditions): { name: string; detail: string } {
  const has = (role: PlaceConditions['roles'][number]) => place.roles.includes(role);
  const names = [
    has('start') && 'partenza',
    has('finish') && 'arrivo',
    has('highest') && 'punto più alto',
  ].filter((name) => name !== false);
  const last = names.pop() ?? '';
  const alone = !has('start') && !has('finish');
  return {
    name: capital(names.length > 0 ? `${names.join(', ')} e ${last}` : last),
    detail: [
      alone && `km ${decimal(place.from_start_m / 1000, 1)}`,
      place.elevation_m !== null && `${decimal(place.elevation_m)} m`,
    ]
      .filter((piece) => piece !== false)
      .join(' · '),
  };
}

/** What was measured near a place, also the less asked for unless told not to. No rows: nothing. */
export function placeReport(place: PlaceConditions, now: Date, withMore = true): PlaceReport {
  const rows: Row[] = [];
  const stations = new Map<number, Measured>();
  const add = (
    kind: Kind,
    from: Measured,
    value: string,
    measured_at: string | null,
    note = '',
  ) => {
    const station = from.station.id;
    const more = MORE.has(kind);
    if (more && !withMore) {
      return;
    }
    stations.set(station, from);
    rows.push({ kind, label: LABELS[kind], value, note, measured_at, station, more });
  };
  const addCurrent = (kind: Kind, from: CurrentValue | null, text: (value: number) => string) =>
    from && add(kind, from, text(from.value), from.measured_at);

  const { temperature, snow_depth, wind_speed, wind_direction, humidity } = place.current;
  addCurrent('temperature', temperature, SAY.temperature);
  addCurrent('snow', snow_depth, SAY.snow);
  const sameWind =
    wind_speed?.station.id === wind_direction?.station.id &&
    wind_speed?.measured_at === wind_direction?.measured_at;
  addCurrent('wind', wind_speed, (v) => wind(v, sameWind && wind_direction?.value));
  if (!sameWind) {
    addCurrent('wind_from', wind_direction, (v) => `da ${compass(v)}`);
  }
  addCurrent('humidity', humidity, SAY.humidity);
  addCurrent('precipitation_1', place.current.precipitation, SAY.precipitation);

  for (const { hours, values } of [
    { hours: 24, values: place.last_24_hours },
    { hours: 72, values: place.last_72_hours },
  ] as const) {
    const addPeriod = (kind: Kind, from: MeasuredPeriod & { hours?: number }, value: string) =>
      add(kind, from, value, null, missing(from, hours, now));
    const { temperature: range, precipitation, snow_depth_change: snow } = values;
    if (range) {
      const [min, max] = [decimal(range.min, 1), decimal(range.max, 1)];
      addPeriod(`temperature_${hours}`, range, min === max ? `${min} °C` : `da ${min} a ${max} °C`);
    }
    if (precipitation) {
      addPeriod(`precipitation_${hours}`, precipitation, SAY.precipitation(precipitation.total));
    }
    if (snow) {
      addPeriod(`snow_${hours}`, snow, SAY.snowChange(snow.value));
    }
  }

  rows.sort(inOrder);
  const said = [...stations.values()]
    .sort((a, b) => a.distance_km - b.distance_km)
    .map((from) => {
      const { id, name } = from.station;
      return {
        id,
        name,
        where: where(from),
        ...withHours(
          rows.filter((row) => row.station === id),
          now,
        ),
      };
    });
  const noted = new Map(said.flatMap((station) => station.rows).map((row) => [row.kind, row]));
  return {
    ...placeTitle(place),
    rows: rows.map((row) => noted.get(row.kind) ?? row),
    stations: said.map(({ id, name, where: far, measured }) => ({
      id,
      name,
      where: far,
      measured,
    })),
  };
}

const inOrder = (a: Row, b: Row) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind);

/** One hour for the values of a station, the last; the earlier ones say theirs. */
function withHours(rows: readonly Row[], now: Date): { measured: string; rows: Row[] } {
  const last = rows
    .map((row) => row.measured_at)
    .filter((at) => at !== null)
    .reduce<string | null>((a, b) => (a === null || Date.parse(b) > Date.parse(a) ? b : a), null);
  return {
    measured: last === null ? '' : moment(last, now),
    rows: rows.map((row) =>
      row.measured_at === null
        ? row
        : { ...row, note: row.measured_at === last ? '' : moment(row.measured_at, now) },
    ),
  };
}

/** The stations of a route, in order along it; last those with only values shown when asked for. */
export function stationsOf(places: readonly PlaceConditions[], now: Date): NearStation[] {
  const found = new Map<number, Omit<NearStation, 'measured'>>();
  for (const place of places) {
    const report = placeReport(place, now);
    const positions = new Map(
      [place.current, place.last_24_hours, place.last_72_hours]
        .flatMap((values) => Object.values(values) as (Measured | null)[])
        .filter((value) => value !== null)
        .map(({ station: s }) => [s.id, position(s)]),
    );
    for (const { id, name, where: far } of report.stations) {
      const station = found.get(id) ?? {
        id,
        name,
        at: positions.get(id) ?? null,
        near: [],
        rows: [],
      };
      station.near.push(`${report.name}: ${far}`);
      // Near two places, a station says the same of both
      const known = new Set(station.rows.map((row) => row.kind));
      station.rows.push(...report.rows.filter((r) => r.station === id && !known.has(r.kind)));
      found.set(id, station);
    }
  }
  const all = [...found.values()];
  const secondary = (station: (typeof all)[number]) => station.rows.every((row) => row.more);
  return [...all.filter((s) => !secondary(s)), ...all.filter(secondary)].map((station) => ({
    ...station,
    ...shownOf(station.rows, now),
  }));
}

/** The values of a station for its popover: the less asked for only when it has no others. */
function shownOf(rows: readonly Row[], now: Date) {
  const secondary = rows.every((row) => row.more);
  return withHours(rows.filter((row) => !row.more || secondary).sort(inOrder), now);
}

/**
 * The stations of a map: those near the route, which say how far they are, then all the others.
 * Of the near ones, what the route takes from another station comes from their own last values.
 */
export function stationsOnMap(
  near: readonly NearStation[],
  latest: readonly LatestStation[],
  now: Date,
): NearStation[] {
  const others = new Map(latest.map((station) => [station.id, station]));
  const joined = near.map((station) => {
    const own = others.get(station.id);
    others.delete(station.id);
    if (!own) {
      return station;
    }
    const known = new Set(station.rows.map((row) => row.kind));
    const rows = [...station.rows, ...latestRows(own, now).filter((row) => !known.has(row.kind))];
    return { ...station, at: position(own), ...shownOf(rows, now) };
  });
  return [
    ...joined,
    ...[...others.values()].map((station) => ({
      id: station.id,
      name: station.name,
      at: position(station),
      near: station.elevation_m === null ? [] : [`A quota ${decimal(station.elevation_m)} m`],
      ...shownOf(latestRows(station, now), now),
    })),
  ];
}

function latestRows(station: LatestStation, now: Date): Row[] {
  const rows: Row[] = [];
  const add = (kind: Kind, value: string, measured_at: string | null, note = '') =>
    rows.push({
      kind,
      label: LABELS[kind],
      value,
      note,
      measured_at,
      station: station.id,
      more: MORE.has(kind),
    });
  const last = new Map(station.values.map((value) => [value.name, value]));
  const current = (kind: Kind, name: string, text: (value: number) => string) => {
    const value = last.get(name);
    if (value) {
      add(kind, text(value.value), value.at);
    }
  };
  current('temperature', 'temperature', SAY.temperature);
  current('snow', 'snow_depth', SAY.snow);
  // The service gives a direction only of the same hour as the speed
  current('wind', 'wind_speed', (v) => wind(v, last.get('wind_direction')?.value));
  current('humidity', 'humidity', SAY.humidity);
  current('precipitation_1', 'precipitation', SAY.precipitation);
  const rain = station.precipitation_24_hours;
  if (rain) {
    const last_measured_at = last.get('precipitation')?.at ?? now.toISOString();
    const note = missing({ hours: rain.hours, last_measured_at }, 24, now);
    add('precipitation_24', SAY.precipitation(rain.total), null, note);
  }
  for (const [kind, change] of [
    ['snow_24', station.snow_change_24_hours],
    ['snow_72', station.snow_change_72_hours],
  ] as const) {
    if (change !== null) {
      add(kind, SAY.snowChange(change), null);
    }
  }
  return rows;
}

function position({
  latitude,
  longitude,
}: Pick<Measured['station'], 'latitude' | 'longitude'>): [number, number] | null {
  // Loose: an older answer has neither
  return latitude == null || longitude == null ? null : [longitude, latitude];
}

/** "misurate 14 ore su 24, fino alle 3:00": what a period lacks; nothing for a whole one. */
function missing(
  value: Pick<MeasuredPeriod, 'last_measured_at'> & { hours?: number },
  hours: number,
  now: Date,
): string {
  const measured = value.hours ?? hours;
  // Those after the last value are not missing: they are still to come, or "until" says it
  const toCome = Math.floor((now.getTime() - Date.parse(value.last_measured_at)) / HOUR_MS);
  return [
    hours - toCome - measured > FEW_HOURS && `misurate ${measured} ore su ${hours}`,
    until(value, now),
  ]
    .filter((note) => note)
    .join(', ');
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function where(from: Measured): string {
  const km = from.distance_km;
  const metres = Math.round(km * 1000);
  const distance =
    metres < 100 ? 'a meno di 100 m' : km < 1 ? `a ${metres} m` : `a ${decimal(km, 1)} km`;
  const height = from.elevation_difference_m;
  if (height === null) {
    const own = from.station.elevation_m;
    return own === null ? distance : `${distance}, a quota ${decimal(own)} m`;
  }
  if (Math.abs(height) < SAME_HEIGHT_METERS) {
    return distance;
  }
  return `${distance}, ${decimal(Math.abs(height))} m più in ${height > 0 ? 'alto' : 'basso'}`;
}

/** From metres per second; the direction is where it comes from. */
function wind(speed: number, direction: number | null | undefined | false): string {
  const kmh = decimal(speed * 3.6);
  if (kmh === '0') {
    return 'assente';
  }
  return `${kmh} km/h${typeof direction === 'number' ? ` da ${compass(direction)}` : ''}`;
}

function compass(degrees: number): string {
  return COMPASS[Math.round(degrees / 45) % COMPASS.length];
}

function inItaly(date: Date) {
  const parts = Object.fromEntries(IN_ITALY.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    // Counted in days, to tell yesterday also when the clocks change
    day: Date.UTC(Number(parts['year']), Number(parts['month']) - 1, Number(parts['day'])),
    date: `${Number(parts['day'])}/${Number(parts['month'])}`,
    hour: Number(parts['hour']),
    time: `${Number(parts['hour'])}:${parts['minute']}`,
  };
}

/** When it was, in Italy: `daysAgo` is 0 for today, `hour` is "alle 15:00". */
function when(instant: string, now: Date) {
  const at = inItaly(new Date(instant));
  return {
    daysAgo: Math.round((inItaly(now).day - at.day) / (24 * HOUR_MS)),
    date: at.date,
    // "l'8", "l'11": the days that start with a vowel
    elided: /^(8|11)\//.test(at.date),
    hour: `${at.hour === 1 ? "all'" : 'alle '}${at.time}`,
  };
}

/** "alle 15:00", "ieri alle 23:00", "il 22/12 alle 23:00". */
function moment(measured_at: string, now: Date): string {
  const { daysAgo, date, elided, hour } = when(measured_at, now);
  const day = daysAgo === 1 ? 'ieri' : `${elided ? "l'" : 'il '}${date}`;
  return daysAgo === 0 ? hour : `${day} ${hour}`;
}

/** "fino alle 3:00" for a period that stopped a while ago; nothing for the others. */
function until(value: Pick<MeasuredPeriod, 'last_measured_at'>, now: Date): string {
  if (now.getTime() - Date.parse(value.last_measured_at) <= STALE_MS) {
    return '';
  }
  const { daysAgo, date, elided, hour } = when(value.last_measured_at, now);
  const day = daysAgo === 0 ? '' : daysAgo === 1 ? 'a ieri ' : `${elided ? "all'" : 'al '}${date} `;
  return `fino ${day}${hour}`;
}
