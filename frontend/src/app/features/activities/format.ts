/** Formatting and simple measures for activities and tracks, kept pure for the tests. */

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

/** Garmin's type keys, in Italian where they are common; others shown as they come. */
const TYPES: Record<string, string> = {
  running: 'Corsa',
  trail_running: 'Trail',
  treadmill_running: 'Tapis roulant',
  cycling: 'Bici',
  road_biking: 'Bici da strada',
  mountain_biking: 'Mountain bike',
  indoor_cycling: 'Bici indoor',
  walking: 'Camminata',
  hiking: 'Escursione',
  lap_swimming: 'Nuoto in piscina',
  open_water_swimming: 'Nuoto in acque libere',
  strength_training: 'Forza',
  yoga: 'Yoga',
};

export function activityTypeLabel(type: string | null): string {
  if (!type) {
    return 'Attività';
  }
  return TYPES[type] ?? type.replaceAll('_', ' ');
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
