import { lengths } from '../activities/slope';
import type { GarminTrack } from '../garmin/garmin.service';
import type { MapPoi } from './poi.store';

/** A time the track went by a place, at its nearest. */
export interface Passage {
  /** From the start of the track. */
  metres: number;
  at: Date;
}

/** A point of interest near a track. */
export interface Met {
  poi: MapPoi;
  /** Metres between it and the track, at the nearest. */
  away: number;
  /** In the order they happened: never empty. */
  passages: Passage[];
}

/** How near the track is to meet a place, in metres. */
export const NEAR_M = 100;
/** A lake is one point on the map, which can be far from its shore. */
export const NEAR_LAKE_M = 300;
/** Metres in a degree of latitude. */
const DEGREE_M = 111_320;

/**
 * The places a track went by, in the order it met them. Worked out here, so that the server never
 * knows what a person was near to.
 */
export function metAlong(pois: readonly MapPoi[], track: GarminTrack): Met[] {
  const { coordinates, seconds } = track;
  if (coordinates.length === 0) {
    return [];
  }
  const metres = lengths(track);
  const start = Date.parse(track.started_at);
  // A box around the track, larger than any limit: most places are nowhere near
  const [first] = coordinates;
  const box = { west: first[0], east: first[0], south: first[1], north: first[1] };
  for (const [lon, lat] of coordinates) {
    box.west = Math.min(box.west, lon);
    box.east = Math.max(box.east, lon);
    box.south = Math.min(box.south, lat);
    box.north = Math.max(box.north, lat);
  }

  const passagesOf = (poi: MapPoi): Met | null => {
    const limit = poi.kind === 'lake' ? NEAR_LAKE_M : NEAR_M;
    // Flat earth around the place: right for the few metres that matter here
    const [lon0, lat0] = poi.at;
    const degree = DEGREE_M * Math.cos((lat0 * Math.PI) / 180);
    const [dx, dy] = [limit / degree, limit / DEGREE_M];
    if (
      lon0 < box.west - dx ||
      lon0 > box.east + dx ||
      lat0 < box.south - dy ||
      lat0 > box.north + dy
    ) {
      return null;
    }
    const passages: Passage[] = [];
    let away = Infinity;
    // The nearest so far of the passage going on
    let nearest: number | null = null;
    let [x0, y0] = [0, 0];
    coordinates.forEach(([lon, lat], i) => {
      const [x, y] = [(lon - lon0) * degree, (lat - lat0) * DEGREE_M];
      const from = i === 0 ? 0 : i - 1;
      if (i === 0) {
        [x0, y0] = [x, y];
      }
      // On the stretch from the point before: a watch can leave many metres between two
      const [ex, ey] = [x - x0, y - y0];
      const length = ex * ex + ey * ey;
      const part = length === 0 ? 0 : Math.min(Math.max(-(x0 * ex + y0 * ey) / length, 0), 1);
      const distance = Math.hypot(x0 + part * ex, y0 + part * ey);
      [x0, y0] = [x, y];
      if (distance <= limit && (nearest === null || distance < nearest)) {
        const between = (values: readonly number[]) =>
          values[from] + part * (values[i] - values[from]);
        const passage = {
          metres: between(metres),
          at: new Date(start + Math.round(between(seconds)) * 1000),
        };
        if (nearest === null) {
          passages.push(passage);
        } else {
          passages[passages.length - 1] = passage;
        }
        nearest = distance;
        away = Math.min(away, distance);
      } else if (distance > 2 * limit) {
        // Well away: a track that wavers around the limit is still the same passage
        nearest = null;
      }
    });
    return passages.length > 0 ? { poi, away, passages } : null;
  };

  return pois
    .map(passagesOf)
    .filter((met) => met !== null)
    .sort((a, b) => a.passages[0].metres - b.passages[0].metres);
}
