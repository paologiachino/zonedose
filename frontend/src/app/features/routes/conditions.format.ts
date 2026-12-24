/** The weather measured near a route as sentences, kept pure for the tests. */

import type { CurrentValue, Measured, MeasuredPeriod, PlaceConditions } from './routes.service';

/** What one station says of a place. */
export interface StationReport {
  id: number;
  name: string;
  /** How far from the place, and how much higher or lower. */
  where: string;
  current: string[];
  day: string[];
  /** Less asked for: humidity, one hour of precipitation and the last three days. */
  more: string[];
}

type Part = 'current' | 'day' | 'more';

/** Values of the same station and the same time make one line, between these two. */
interface Entry {
  part: Part;
  before: string;
  text: string;
  after: string;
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

/** "Partenza e arrivo · 580 m": the distance only where the name does not say it. */
export function placeTitle(place: PlaceConditions): string {
  const has = (role: PlaceConditions['roles'][number]) => place.roles.includes(role);
  const names = [
    has('start') && 'partenza',
    has('finish') && 'arrivo',
    has('highest') && 'punto più alto',
  ].filter((name) => name !== false);
  const last = names.pop() ?? '';
  const name = names.length > 0 ? `${names.join(', ')} e ${last}` : last;
  const alone = !has('start') && !has('finish');
  return [
    capital(name),
    alone && `km ${decimal(place.from_start_m / 1000, 1)}`,
    place.elevation_m !== null && `${decimal(place.elevation_m)} m`,
  ]
    .filter((piece) => piece !== false)
    .join(' · ');
}

/** What was measured near a place, by station, the nearest first. Empty: nothing. */
export function byStation(place: PlaceConditions, now: Date): StationReport[] {
  const found = new Map<number, { from: Measured; entries: Entry[] }>();
  const add = (from: Measured, entry: Entry) => {
    const station = found.get(from.station.id) ?? { from, entries: [] };
    station.entries.push(entry);
    found.set(from.station.id, station);
  };
  const addCurrent = (value: CurrentValue | null, text: string, part: Part = 'current') =>
    value && add(value, { part, before: '', text, after: ` · ${moment(value, now)}` });

  const { temperature, snow_depth, wind_speed, wind_direction, humidity } = place.current;
  const rain = place.current.precipitation;
  addCurrent(temperature, temperature ? `${decimal(temperature.value, 1)} °C` : '');
  addCurrent(snow_depth, snow_depth ? `neve ${decimal(snow_depth.value)} cm` : '');
  const sameWind =
    wind_speed?.station.id === wind_direction?.station.id &&
    wind_speed?.measured_at === wind_direction?.measured_at;
  addCurrent(wind_speed, wind_speed ? wind(wind_speed.value, sameWind && wind_direction) : '');
  if (!sameWind || !wind_speed) {
    addCurrent(wind_direction, wind_direction ? `vento da ${compass(wind_direction.value)}` : '');
  }
  addCurrent(humidity, humidity ? `umidità ${decimal(humidity.value)}%` : '', 'more');
  addCurrent(rain, rain ? `precipitazioni ${decimal(rain.value, 1)} mm in un'ora` : '', 'more');

  const periods = [
    { hours: 24, part: 'day', values: place.last_24_hours },
    { hours: 72, part: 'more', values: place.last_72_hours },
  ] as const;
  for (const { hours, part, values } of periods) {
    const addPeriod = (value: MeasuredPeriod & { hours?: number }, text: string) => {
      const measured = value.hours ?? hours;
      // Those after the last value are not missing: they are still to come, or "until" says it
      const toCome = Math.floor((now.getTime() - Date.parse(value.last_measured_at)) / HOUR_MS);
      const notes = [
        value.hours !== undefined &&
          hours - toCome - measured > FEW_HOURS &&
          `misurate ${measured} ore su ${hours}`,
        until(value, now),
      ].filter((note) => note);
      const after = notes.length > 0 ? ` (${notes.join(', ')})` : '';
      add(value, { part, before: `Ultime ${hours} ore: `, text, after });
    };
    const { temperature: range, precipitation, snow_depth_change: snow } = values;
    if (range) {
      const [min, max] = [decimal(range.min, 1), decimal(range.max, 1)];
      addPeriod(range, min === max ? `${min} °C` : `da ${min} a ${max} °C`);
    }
    if (precipitation) {
      addPeriod(precipitation, `precipitazioni ${decimal(precipitation.total, 1)} mm`);
    }
    if (snow) {
      const change = decimal(snow.value);
      const sign = snow.value > 0 ? '+' : '';
      addPeriod(snow, change === '0' ? 'neve invariata' : `neve ${sign}${change} cm`);
    }
  }

  return [...found.values()]
    .sort((a, b) => a.from.distance_km - b.from.distance_km)
    .map(({ from, entries }) => ({
      id: from.station.id,
      name: from.station.name,
      where: where(from),
      current: lines(entries, 'current'),
      day: lines(entries, 'day'),
      more: lines(entries, 'more'),
    }));
}

function lines(entries: readonly Entry[], part: Part): string[] {
  const texts = new Map<string, { entry: Entry; texts: string[] }>();
  for (const entry of entries.filter((e) => e.part === part)) {
    const key = `${entry.before}|${entry.after}`;
    const line = texts.get(key) ?? { entry, texts: [] };
    line.texts.push(entry.text);
    texts.set(key, line);
  }
  return [...texts.values()].map(({ entry, texts: all }) =>
    capital(`${entry.before}${all.join(' · ')}${entry.after}`),
  );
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
function wind(speed: number, direction: CurrentValue | null | false): string {
  const kmh = decimal(speed * 3.6);
  if (kmh === '0') {
    return 'vento assente';
  }
  return `vento ${kmh} km/h${direction ? ` da ${compass(direction.value)}` : ''}`;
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
function moment(value: CurrentValue, now: Date): string {
  const { daysAgo, date, elided, hour } = when(value.measured_at, now);
  const day = daysAgo === 1 ? 'ieri' : `${elided ? "l'" : 'il '}${date}`;
  return daysAgo === 0 ? hour : `${day} ${hour}`;
}

/** "fino alle 3:00" for a period that stopped a while ago; nothing for the others. */
function until(value: MeasuredPeriod, now: Date): string {
  if (now.getTime() - Date.parse(value.last_measured_at) <= STALE_MS) {
    return '';
  }
  const { daysAgo, date, elided, hour } = when(value.last_measured_at, now);
  const day = daysAgo === 0 ? '' : daysAgo === 1 ? 'a ieri ' : `${elided ? "all'" : 'al '}${date} `;
  return `fino ${day}${hour}`;
}
