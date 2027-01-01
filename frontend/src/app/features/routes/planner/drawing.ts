/** The points of a route being drawn and every change to them, kept pure for the tests. */

/** [longitude, latitude], as in GeoJSON. */
export type Place = readonly [number, number];

/** A point placed by hand. */
export interface Waypoint {
  /** Tells it apart while others are added and removed around it. */
  id: number;
  lon: number;
  lat: number;
  /** The leg that ends here is a straight line, not a way of the routing engine. */
  straight: boolean;
  /**
   * The leg that ends here goes back over a way already gone. The engine would often choose
   * another one: downhill it prefers other roads.
   */
  back?: boolean;
  /** Of the point of interest it is on; not there for any other place. */
  name?: string;
}

export type Waypoints = readonly Waypoint[];

/** The points now, with what "Annulla" and "Ripeti" go back and forth to. */
export interface History {
  past: readonly Waypoints[];
  now: Waypoints;
  future: readonly Waypoints[];
}

/** RouteDrawing in the backend refuses more. */
export const MAX_POINTS = 100;

export const EMPTY: History = { past: [], now: [], future: [] };

/** What a point is called on the map: A and B at the ends, a number between them. */
export function pointSign(index: number, count: number): string {
  return index === 0 ? 'A' : index === count - 1 ? 'B' : String(index);
}

/** The same in words. */
export function pointLabel(index: number, count: number): string {
  const sign = pointSign(index, count);
  return `${sign === 'A' ? 'Partenza' : sign === 'B' ? 'Arrivo' : 'Punto'} ${sign}`;
}

/** The new points, unless they are too many: then nothing happens. */
function change(h: History, points: Waypoints): History {
  if (points.length > MAX_POINTS) {
    return h;
  }
  // No leg ends at the first point
  const now = points.map((p, i) =>
    i === 0 && (p.straight || p.back) ? { ...p, straight: false, back: false } : p,
  );
  return { past: [...h.past, h.now], now, future: [] };
}

function nextId(points: Waypoints): number {
  return points.reduce((max, p) => Math.max(max, p.id), 0) + 1;
}

/** A point after the last one. */
export function add(h: History, [lon, lat]: Place, straight = false, name?: string): History {
  return change(h, [...h.now, { id: nextId(h.now), lon, lat, straight, ...(name && { name }) }]);
}

/** A point in the middle of a leg, counted from 0: both halves go on being what the leg was. */
export function insert(h: History, leg: number, [lon, lat]: Place, name?: string): History {
  const end = h.now[leg + 1];
  if (!h.now[leg] || !end) {
    return h;
  }
  const point = { ...end, id: nextId(h.now), lon, lat, name };
  return change(h, [...h.now.slice(0, leg + 1), point, ...h.now.slice(leg + 1)]);
}

export function move(h: History, index: number, [lon, lat]: Place, name?: string): History {
  const point = h.now[index];
  if (!point || (point.lon === lon && point.lat === lat)) {
    return h;
  }
  return change(
    h,
    h.now.map((p, i) => (i === index ? { ...p, lon, lat, name } : p)),
  );
}

/** Gives a point the name of the place it is on. The line stays: there is nothing to undo. */
export function rename(h: History, index: number, name: string): History {
  return { ...h, now: h.now.map((p, i) => (i === index ? { ...p, name } : p)) };
}

/** Puts a point in another place of the order; its leg goes on being straight if it was. */
export function reorder(h: History, from: number, to: number): History {
  const point = h.now[from];
  if (!point || !h.now[to] || from === to) {
    return h;
  }
  const points = h.now.filter((_, i) => i !== from);
  points.splice(to, 0, point);
  if (from > to && !point.back && h.now[to].back) {
    // A new point, dragged into the way back: a detour of it
    points[to] = { ...point, back: true };
    return change(h, points);
  }
  const before = new Map(h.now.map((p, i) => [p.id, h.now[i - 1]?.id]));
  return change(
    h,
    // A leg from another point is a new one, not the way back over one already gone
    points.map((p, i) =>
      p.back && before.get(p.id) !== points[i - 1]?.id ? { ...p, back: false } : p,
    ),
  );
}

export function remove(h: History, index: number): History {
  return h.now[index]
    ? change(
        h,
        h.now.filter((_, i) => i !== index),
      )
    : h;
}

/** Between the way of the engine and a straight line, for the leg that ends at a point. */
export function toggleStraight(h: History, index: number): History {
  return index > 0 && h.now[index]
    ? change(
        h,
        h.now.map((p, i) => (i === index ? { ...p, straight: !p.straight } : p)),
      )
    : h;
}

/** Whether the last point is already where the first one is. */
export function isLoop(points: Waypoints): boolean {
  const [first, last] = [points[0], points.at(-1)];
  return points.length > 1 && first.lon === last?.lon && first.lat === last.lat;
}

/** Back to the start from the last point. */
export function closeLoop(h: History, straight = false): History {
  const [start] = h.now;
  return h.now.length < 2 || isLoop(h.now)
    ? h
    : add(h, [start.lon, start.lat], straight, start.name);
}

/** Back to the start by the same way. */
export function outAndBack(h: History): History {
  if (h.now.length < 2) {
    return h;
  }
  const id = nextId(h.now);
  const back = h.now
    .slice(0, -1)
    // The leg back to a point is the one that left it
    .map((p, i) => ({ ...p, straight: h.now[i + 1].straight, back: !h.now[i + 1].back }))
    .reverse()
    .map((p, i) => ({ ...p, id: id + i }));
  return change(h, [...h.now, ...back]);
}

export function undo(h: History): History {
  const before = h.past.at(-1);
  return before ? { past: h.past.slice(0, -1), now: before, future: [h.now, ...h.future] } : h;
}

export function redo(h: History): History {
  const [after, ...future] = h.future;
  return after ? { past: [...h.past, h.now], now: after, future } : h;
}
