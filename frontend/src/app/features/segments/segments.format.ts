/** Words and figures of segments, kept pure for the tests. */

import { HttpErrorResponse } from '@angular/common/http';

import { formatDuration, formatPaceFromSpeed, formatSpeed } from '../activities/format';
import type { GarminActivity } from '../garmin/garmin.service';
import type { Segment, SegmentSport } from './segments.service';

/** The shortest segment and the longest name the backend accepts. */
export const MIN_SEGMENT_M = 300;
export const MAX_SEGMENT_NAME = 100;

/** From this average grade, in percent, a stretch is called a climb or a descent. */
const STEEP_GRADE = 3;

export const SEGMENT_SPORTS: readonly SegmentSport[] = [
  'cycling',
  'cross_country_skiing',
  'hiking',
];

export const SEGMENT_SPORT_LABELS: Record<SegmentSport, string> = {
  cycling: 'Ciclismo',
  cross_country_skiing: 'Sci di fondo',
  hiking: 'Escursionismo',
};

/** The colours of the activity list's badges (Tailwind classes, spelled out so the build keeps them). */
export const SEGMENT_SPORT_BADGES: Record<SegmentSport, string> = {
  cycling: 'bg-sky-100 text-sky-800',
  cross_country_skiing: 'bg-slate-200 text-slate-800',
  hiking: 'bg-lime-100 text-lime-800',
};

/**
 * The colours of the lines on the map: the badges' hues, except for skiing,
 * whose grey would pass for a road. Told apart by colour-blind people too
 * (checked in all pairs).
 */
export const SEGMENT_SPORT_COLORS: Record<SegmentSport, string> = {
  cycling: '#0369a1',
  cross_country_skiing: '#c026d3',
  hiking: '#65a30d',
};

/** What a segment is like to cover. */
export type SegmentTerrain = 'climb' | 'descent' | 'flat';

export const SEGMENT_TERRAINS: readonly SegmentTerrain[] = ['climb', 'descent', 'flat'];

export const SEGMENT_TERRAIN_LABELS: Record<SegmentTerrain, string> = {
  climb: 'Salita',
  descent: 'Discesa',
  flat: 'Pianura',
};

/**
 * A proposal is what it was found as. A segment made by hand goes by its
 * average grade, with the limit `suggestedName` has; null without altitudes.
 */
export function segmentTerrain(
  segment: Pick<Segment, 'kind' | 'average_grade'>,
): SegmentTerrain | null {
  if (segment.kind !== 'custom') {
    return segment.kind;
  }
  const grade = segment.average_grade;
  if (grade === null) {
    return null;
  }
  if (Math.abs(grade) < STEEP_GRADE) {
    return 'flat';
  }
  return grade > 0 ? 'climb' : 'descent';
}

/** By what to sort, as written in the address: the greatest first, or the least with "-asc". */
export type SegmentSort = 'passes' | 'passes-asc' | 'length' | 'length-asc';

/** The segments sorted; equal ones, and all of them with null, stay in the order given. */
export function sortSegments<T extends Pick<Segment, 'passes' | 'length_m'>>(
  segments: readonly T[],
  sort: SegmentSort | null,
): T[] {
  if (sort === null) {
    return [...segments];
  }
  const key = sort.startsWith('passes') ? 'passes' : 'length_m';
  const sign = sort.endsWith('-asc') ? 1 : -1;
  return [...segments].sort((a, b) => sign * (a[key] - b[key]));
}

/** Cycling that is not comparable with a ride on the road: helped by a motor, or not outdoors. */
const NOT_A_RIDE = ['e_bike', 'ebike', 'e_enduro', 'virtual', 'indoor'];

/**
 * The segment sport of an activity; null when its type has no segments. The
 * same rule as `SegmentSports.Of` in the backend, which has the last word:
 * change them together.
 */
export function segmentSport(
  activity: Pick<GarminActivity, 'sport' | 'type'>,
): SegmentSport | null {
  const type = activity.type?.toLowerCase() ?? '';
  switch (activity.sport) {
    case 'cycling':
      return NOT_A_RIDE.some((word) => type.includes(word)) ? null : 'cycling';
    case 'winter':
      return type.includes('cross_country') || type.includes('skate_ski')
        ? 'cross_country_skiing'
        : null;
    case 'walking':
      return type.includes('hiking') ? 'hiking' : null;
    default:
      return null;
  }
}

/** 6.12 -> "6,1%". */
export function formatGrade(percent: number | null): string {
  if (percent === null) {
    return '—';
  }
  // + 0: a tiny descent rounds to zero, not to "-0,0%"
  const rounded = Math.round(percent * 10) / 10 + 0;
  return `${rounded.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** The gap from the best time: "+0:16", a dash for the best itself. */
export function formatGap(seconds: number): string {
  return Math.round(seconds) === 0 ? '—' : `+${formatDuration(seconds)}`;
}

/** Pace for a hike, speed for the other sports. */
export function formatPassSpeed(sport: SegmentSport, metersPerSecond: number): string {
  return sport === 'hiking' ? formatPaceFromSpeed(metersPerSecond) : formatSpeed(metersPerSecond);
}

/** 900 -> "900 m", 3200 -> "3,2 km". */
export function formatLength(meters: number): string {
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} km`;
}

/** A name from the figures of a stretch: "Salita di 3,2 km al 6%". A proposal is already known to be a climb or flat. */
export function suggestedName(
  meters: number,
  grade: number | null,
  kind: Segment['kind'] = 'custom',
): string {
  const length = formatLength(meters);
  if (kind === 'flat') {
    return `Tratto in piano di ${length}`;
  }
  if (grade === null || (kind === 'custom' && Math.abs(grade) < STEEP_GRADE)) {
    return `Tratto di ${length}`;
  }
  return `${grade > 0 ? 'Salita' : 'Discesa'} di ${length} al ${Math.round(Math.abs(grade))}%`;
}

/** What the person was doing when the backend refused, to word the message. */
export type SegmentAction =
  'load' | 'create' | 'rename' | 'move' | 'delete' | 'confirm' | 'dismiss';

const FAILED: Record<SegmentAction, string> = {
  load: 'Non è stato possibile caricare i segmenti. Riprova.',
  create: 'Non è stato possibile creare il segmento. Riprova.',
  rename: 'Non è stato possibile rinominare il segmento. Riprova.',
  move: 'Non è stato possibile spostare inizio e fine. Riprova.',
  delete: 'Non è stato possibile eliminare il segmento. Riprova.',
  confirm: 'Non è stato possibile creare il segmento. Riprova.',
  dismiss: 'Non è stato possibile togliere la proposta. Riprova.',
};

/** The backend's refusal as a sentence in Italian. */
export function describeSegmentError(error: unknown, action: SegmentAction): string {
  const status = error instanceof HttpErrorResponse ? error.status : null;
  if (status === 0) {
    return 'Il server non risponde. Riprova tra poco.';
  }
  if (status === 422 && action === 'create') {
    return `Questo tratto non può diventare un segmento: deve essere lungo almeno ${MIN_SEGMENT_M} m e avere un nome.`;
  }
  if (status === 422 && (action === 'rename' || action === 'confirm')) {
    return `Il nome deve avere da 1 a ${MAX_SEGMENT_NAME} caratteri.`;
  }
  if (status === 404 && action === 'create') {
    return 'Questa attività non ha più un percorso: forse è stata cancellata su Garmin.';
  }
  if (status === 422 && action === 'move') {
    return `Scegli un tratto di almeno ${MIN_SEGMENT_M} m.`;
  }
  if (status === 404 && action === 'move') {
    return 'Il segmento, o l’attività su cui scegli il tratto, non c’è più.';
  }
  if (status === 404 && action === 'rename') {
    return 'Questo segmento non esiste più.';
  }
  if (status === 404 && action === 'confirm') {
    return 'Questa proposta non c’è più.';
  }
  return FAILED[action];
}
