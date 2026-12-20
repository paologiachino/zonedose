/** Formatting and simple measures for activities and tracks, kept pure for the tests. */

import type { ChartOption } from '../../shared/charts/chart-renderer';
import { HR_ZONE_RAMP, MUTED, NAVY, POWER_ZONE_RAMP } from '../../shared/charts/palette';
import type { GarminTrack, Sport } from '../garmin/garmin.service';

/** 10512 m -> "10,51 km"; short distances in metres. */
export function formatDistance(meters: number | null): string {
  if (meters === null) {
    return '—';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`;
}

/** 3725 s -> "1:02:05"; under an hour "45:07". */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) {
    return '—';
  }
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Pace per kilometre, as runners read it: "5:12 /km". */
export function formatPace(seconds: number | null, meters: number | null): string {
  if (seconds === null || meters === null || meters <= 0) {
    return '—';
  }
  return `${formatDuration((seconds / meters) * 1000)} /km`;
}

/**
 * Garmin's type keys, in Italian where they are common; others shown as they
 * come. Written without the suffix Garmin adds to its newer keys (_ws for
 * winter sports, _v2), see activityTypeLabel.
 */
const TYPES: Record<string, string> = {
  running: 'Corsa',
  street_running: 'Corsa su strada',
  trail_running: 'Trail',
  track_running: 'Corsa in pista',
  treadmill_running: 'Tapis roulant',
  indoor_running: 'Corsa indoor',
  virtual_run: 'Corsa virtuale',
  ultra_run: 'Ultramaratona',
  obstacle_run: 'Corsa a ostacoli',
  cycling: 'Bici',
  road_biking: 'Bici da strada',
  mountain_biking: 'Mountain bike',
  gravel_cycling: 'Gravel',
  cyclocross: 'Ciclocross',
  downhill_biking: 'Downhill',
  enduro_mtb: 'Enduro',
  e_enduro_mtb: 'E-enduro',
  track_cycling: 'Bici su pista',
  indoor_cycling: 'Bici indoor',
  virtual_ride: 'Bici virtuale',
  recumbent_cycling: 'Bici reclinata',
  bmx: 'BMX',
  e_bike_fitness: 'E-bike',
  e_bike_mountain: 'E-mountain bike',
  walking: 'Camminata',
  casual_walking: 'Passeggiata',
  speed_walking: 'Camminata veloce',
  indoor_walking: 'Camminata indoor',
  hiking: 'Escursione',
  mountaineering: 'Alpinismo',
  cross_country_skiing: 'Sci di fondo',
  cross_country_classic_skiing: 'Sci di fondo, classico',
  skate_skiing: 'Sci di fondo, pattinato',
  resort_skiing_snowboarding: 'Sci alpino e snowboard',
  resort_skiing: 'Sci alpino',
  resort_snowboarding: 'Snowboard',
  backcountry_skiing_snowboarding: 'Scialpinismo',
  backcountry_skiing: 'Scialpinismo',
  snow_shoe: 'Ciaspole',
  skating: 'Pattinaggio su ghiaccio',
  inline_skating: 'Pattinaggio in linea',
  swimming: 'Nuoto',
  lap_swimming: 'Nuoto in piscina',
  open_water_swimming: 'Nuoto in acque libere',
  strength_training: 'Forza',
  indoor_cardio: 'Cardio',
  fitness_equipment: 'Attrezzi',
  elliptical: 'Ellittica',
  stair_climbing: 'Scale',
  indoor_rowing: 'Vogatore',
  indoor_climbing: 'Arrampicata indoor',
  rock_climbing: 'Arrampicata su roccia',
  hiit: 'HIIT',
  yoga: 'Yoga',
  pilates: 'Pilates',
  breathwork: 'Respirazione',
  rowing: 'Canottaggio',
  kayaking: 'Kayak',
  stand_up_paddleboarding: 'SUP',
  sailing: 'Vela',
  surfing: 'Surf',
  multi_sport: 'Multisport',
  // Garmin spells padel with two d's; the single-d key is kept in case it is corrected
  paddelball: 'Padel',
  padelball: 'Padel',
  volleyball: 'Pallavolo',
  other: 'Altro',
};

export function activityTypeLabel(type: string | null): string {
  if (!type) {
    return 'Attività';
  }
  const key = type.replace(/_(ws|v\d+)$/, '');
  return TYPES[key] ?? key.replaceAll('_', ' ');
}

/** Length of a track along the Earth's surface (haversine), in metres. */
export function trackLength(coordinates: readonly [number, number][]): number {
  const r = 6371008.8;
  const rad = Math.PI / 180;
  let total = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const [lon1, lat1] = coordinates[i - 1];
    const [lon2, lat2] = coordinates[i];
    const dLat = (lat2 - lat1) * rad;
    const dLon = (lon2 - lon1) * rad;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    total += 2 * r * Math.asin(Math.sqrt(a));
  }
  return total;
}

/** Average of the values the watch recorded (nulls skipped), rounded; null if none. */
export function average(values: readonly (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length === 0
    ? null
    : Math.round(present.reduce((a, b) => a + b, 0) / present.length);
}

/** Zonedose's sport categories, as the list shows them. */
export const SPORT_LABELS: Record<Sport, string> = {
  running: 'Corsa',
  cycling: 'Ciclismo',
  swimming: 'Nuoto',
  walking: 'Camminata ed escursionismo',
  fitness: 'Palestra e fitness',
  water: "Sport d'acqua",
  winter: 'Sport invernali',
  other: 'Altro',
};

/** Badge colours of each sport (Tailwind classes, spelled out so the build keeps them). */
export const SPORT_BADGES: Record<Sport, string> = {
  running: 'bg-orange-100 text-orange-800',
  cycling: 'bg-sky-100 text-sky-800',
  swimming: 'bg-cyan-100 text-cyan-800',
  walking: 'bg-lime-100 text-lime-800',
  fitness: 'bg-violet-100 text-violet-800',
  water: 'bg-teal-100 text-teal-800',
  winter: 'bg-slate-200 text-slate-800',
  other: 'bg-slate-100 text-slate-700',
};

/** Sports where pace (min/km) says more than speed (km/h). */
export function usesPace(sport: Sport | undefined): boolean {
  return sport === 'running' || sport === 'walking';
}

/** 3.33 m/s -> "12,0 km/h". */
export function formatSpeed(metersPerSecond: number | null): string {
  if (metersPerSecond === null || metersPerSecond <= 0) {
    return '—';
  }
  return `${(metersPerSecond * 3.6).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km/h`;
}

/** 3.33 m/s -> "5:00 /km". */
export function formatPaceFromSpeed(metersPerSecond: number | null): string {
  return metersPerSecond === null || metersPerSecond <= 0
    ? '—'
    : formatPace(1000 / metersPerSecond, 1000);
}

/** A number with its unit, Italian style, or a dash when missing. */
export function formatNumber(value: number | null, unit = '', digits = 0): string {
  if (value === null) {
    return '—';
  }
  const text = value.toLocaleString('it-IT', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return unit ? `${text} ${unit}` : text;
}

/** Garmin's Training Effect labels, in Italian. */
const EFFECT_LABELS: Record<string, string> = {
  RECOVERY: 'Recupero',
  BASE: 'Base',
  TEMPO: 'Tempo',
  LACTATE_THRESHOLD: 'Soglia del lattato',
  VO2MAX: 'VO2 max',
  ANAEROBIC_CAPACITY: 'Capacità anaerobica',
  SPEED: 'Velocità',
  NO_BENEFIT: 'Nessun beneficio',
};

/** Colours of the main benefit, keyed by Garmin's label: light pills take dark text. */
const EFFECT_COLOURS: Record<string, { background: string; text: string }> = {
  RECOVERY: { background: '#C0C0C0', text: NAVY },
  BASE: { background: '#66B2FF', text: NAVY },
  TEMPO: { background: '#E0A030', text: NAVY },
  LACTATE_THRESHOLD: { background: '#FF9933', text: NAVY },
  VO2MAX: { background: '#CC0000', text: '#ffffff' },
  ANAEROBIC_CAPACITY: { background: '#B266FF', text: NAVY },
  SPEED: { background: '#B266FF', text: NAVY },
};
const NEUTRAL_EFFECT = { background: '#475569', text: '#ffffff' };

/** The pill colours of a benefit; neutral for no benefit and labels Garmin may add. */
export function effectColours(label: string | null): { background: string; text: string } {
  return (label && EFFECT_COLOURS[label]) || NEUTRAL_EFFECT;
}

export function trainingEffectLabel(label: string | null): string {
  if (!label) {
    return '—';
  }
  return EFFECT_LABELS[label] ?? label.replaceAll('_', ' ').toLowerCase();
}

/** One zone: its number, time in it and share of the time in all zones. */
export interface Zone {
  zone: number;
  seconds: number;
  percent: number;
}

/** Seconds in each zone as bars; null when Garmin counted none. */
export function zones(seconds: readonly (number | null)[] | null): Zone[] | null {
  if (!seconds) {
    return null;
  }
  const values = seconds.map((s) => s ?? 0);
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) {
    return null;
  }
  return values.map((s, i) => ({ zone: i + 1, seconds: s, percent: (s / total) * 100 }));
}

/**
 * Heart rate zone colours, Z1 first: navy shades, Z1 lightest. Every zone is
 * labelled where it is drawn, so the shade is never the only cue.
 */
export const HR_ZONE_COLOURS: readonly string[] = HR_ZONE_RAMP;

/** Power zone colours, Z1 first: navy shades, Z1 lightest, each zone labelled. */
export const POWER_ZONE_COLOURS: readonly string[] = POWER_ZONE_RAMP;

/** "20:00 · 40%": time in a zone and its share. */
function zoneText(z: Zone): string {
  return `${formatDuration(z.seconds)} · ${z.percent.toFixed(0)}%`;
}

/**
 * Time in zones as horizontal bars, Z1 on top: each bar as long as its share,
 * in its zone's colour, with time and share written after it.
 */
export function zoneBarsOption(zones: readonly Zone[], colours: readonly string[]): ChartOption {
  return {
    animation: false,
    grid: { left: 8, right: 96, top: 4, bottom: 4, containLabel: true },
    xAxis: { type: 'value', min: 0, max: 100, show: false },
    yAxis: {
      type: 'category',
      inverse: true,
      data: zones.map((z) => `Z${z.zone}`),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: MUTED },
    },
    series: [
      {
        type: 'bar',
        barWidth: '60%',
        // No grey track: a thin navy outline keeps the lightest zones visible on white
        data: zones.map((z, i) => ({
          value: z.percent,
          itemStyle: {
            color: colours[i % colours.length],
            borderColor: NAVY,
            borderWidth: 1,
            borderRadius: 4,
          },
          label: {
            show: true,
            position: 'right',
            formatter: zoneText(z),
            color: NAVY,
          },
        })),
      },
    ],
  };
}

/** What the zone bars show, for screen readers: "Potenza: Z1 10:00 · 20%, …". */
export function zonesLabel(title: string, zones: readonly Zone[]): string {
  return `${title}: ${zones.map((z) => `Z${z.zone} ${zoneText(z)}`).join(', ')}`;
}

/** 5 -> "5 s", 60 -> "1 min", 1200 -> "20 min", 3600 -> "1 h". */
export function formatSpan(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} s`;
  }
  if (seconds < 3600) {
    return `${seconds / 60} min`;
  }
  return `${seconds / 3600} h`;
}

/** A line of a chart along the activity: one value per point, null where missing. */
export interface Series {
  key: 'heart_rate' | 'pace' | 'speed' | 'power' | 'cadence' | 'altitude';
  label: string;
  values: (number | null)[];
  /** How a value reads (axis labels). */
  format: (value: number) => string;
  /** Lower is better and drawn higher (pace). */
  inverted: boolean;
}

/** The x axis of the charts: kilometres when the watch measured distance, else minutes. */
export interface Axis {
  values: number[];
  label: string;
  format: (value: number) => string;
}

/** Whether the watch measured the distance at every point, so charts can follow it. */
export function hasDistance(track: GarminTrack): boolean {
  const distances = track.distance_m ?? [];
  return distances.length > 0 && distances.every((d) => d !== null);
}

/** At most this many points per chart: more adds nothing on a screen. */
export const MAX_CHART_POINTS = 900;

/** Every n-th index so that at most `max` remain, the last one included. */
export function sampleIndexes(length: number, max = MAX_CHART_POINTS): number[] {
  if (length <= max) {
    return Array.from({ length }, (_, i) => i);
  }
  const step = (length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => Math.round(i * step));
}

/**
 * The charts of a track: what the watch measured, sampled for the screen.
 * Running cadence is doubled to steps per minute, as Garmin Connect shows it;
 * pace slower than 20 min/km (standing still) is left out.
 */
export function trackCharts(
  track: GarminTrack,
  sport: Sport | undefined,
  by?: 'distance' | 'time',
): { axis: Axis; series: Series[]; indexes: number[] } {
  const picked = sampleIndexes(track.seconds.length);
  const pick = <T>(values: readonly T[]) => picked.map((i) => values[i] ?? null);
  const distances = pick(track.distance_m ?? []);
  const byDistance = by ? by === 'distance' && hasDistance(track) : hasDistance(track);
  const axis: Axis = byDistance
    ? {
        values: distances.map((d) => (d as number) / 1000),
        label: 'km',
        format: (v) => formatNumber(v, 'km', 1),
      }
    : {
        values: pick(track.seconds).map((s) => (s ?? 0) / 60),
        label: 'min',
        format: (v) => formatDuration(v * 60),
      };
  const speeds = pick(track.speed_mps ?? []);
  const steps = sport === 'running' || sport === 'walking' ? 2 : 1;
  const candidates: Series[] = [
    {
      key: 'heart_rate',
      label: 'Frequenza cardiaca',
      values: pick(track.heart_rate),
      format: (v) => `${Math.round(v)} bpm`,
      inverted: false,
    },
    usesPace(sport)
      ? {
          key: 'pace',
          label: 'Passo',
          values: speeds.map((v) => (v !== null && v > 1000 / 1200 ? 1000 / v : null)),
          format: (v) => `${formatDuration(v)} /km`,
          inverted: true,
        }
      : {
          key: 'speed',
          label: 'Velocità',
          values: speeds.map((v) => (v === null ? null : v * 3.6)),
          format: (v) => `${formatNumber(v, 'km/h', 1)}`,
          inverted: false,
        },
    {
      key: 'power',
      label: 'Potenza',
      values: pick(track.power_w ?? []),
      format: (v) => `${Math.round(v)} W`,
      inverted: false,
    },
    {
      key: 'cadence',
      label: 'Cadenza',
      values: pick(track.cadence_rpm ?? []).map((v) => (v === null ? null : v * steps)),
      format: (v) => `${Math.round(v)} ${steps === 2 ? 'passi/min' : 'rpm'}`,
      inverted: false,
    },
    {
      key: 'altitude',
      label: 'Quota',
      values: pick(track.altitude_m),
      format: (v) => `${Math.round(v)} m`,
      inverted: false,
    },
  ];
  // A chart with nothing to draw (no power meter, say) is left out
  return {
    axis,
    series: candidates.filter((s) => s.values.some((v) => v !== null)),
    // Full-track index of each point: the same as the elevation profile's
    indexes: picked,
  };
}
