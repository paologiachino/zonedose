import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { plannedRouteDetail } from '../../../../testing/routes';
import { RoutesService } from '../routes.service';
import { add, EMPTY, History, move, outAndBack, toggleStraight, undo } from './drawing';
import type { Leg } from './drawn-line';
import { LegsStore } from './legs.store';
import { Terrain } from '../../../shared/map/terrain';

interface Asked {
  from: [number, number];
  to: [number, number];
  sport: string;
  type: string | null;
  answer: (leg: Leg) => void;
  refuse: (error: unknown) => void;
}

const refused = (status: number, code?: string) =>
  new HttpErrorResponse({ status, error: code ? { code } : null });
const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
};

describe('LegsStore', () => {
  let store: LegsStore;
  let asked: Asked[];

  beforeEach(() => {
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        LegsStore,
        {
          provide: RoutesService,
          useValue: {
            leg: (q: Omit<Asked, 'answer' | 'refuse'>) =>
              new Promise<Leg>((answer, refuse) => asked.push({ ...q, answer, refuse })),
          },
        },
        {
          provide: Terrain,
          useValue: { elevations: async (places: unknown[]) => places.map(() => null) },
        },
      ],
    });
    store = TestBed.inject(LegsStore);
  });

  const drawn = (count: number) =>
    Array.from({ length: count }, (_, i) => i).reduce(
      (h, i) => add(h, [7 + i / 100, 45]),
      EMPTY as History,
    );
  const show = (h: History, sport: 'cycling' | 'hiking' = 'cycling') =>
    store.update(h.now, sport, null);
  /** Answers with a line straight from one end to the other. */
  const answer = async (...which: Asked[]) => {
    for (const a of which) {
      a.answer({ coordinates: [a.from, a.to], altitude_m: [600, 610] });
    }
    await flush();
  };

  it('has no line before two points, then that of its legs', async () => {
    show(drawn(1));
    expect(store.line()).toBeNull();
    expect(store.pending()).toBe(false);
    show(drawn(3));
    expect(store.pending()).toBe(true);
    await answer(asked[0]);
    expect(store.line()).toBeNull();
    await answer(asked[1]);
    expect(store.line()?.coordinates).toEqual([
      [7, 45],
      [7.01, 45],
      [7.02, 45],
    ]);
    expect(store.line()?.at).toEqual([0, 1, 2]);
  });

  it('asks two legs when a middle point is moved, and none when it is put back', async () => {
    const h = drawn(4);
    show(h);
    await answer(...asked);
    asked = [];
    const moved = move(h, 1, [7.5, 45.5]);
    show(moved);
    expect(asked.map((a) => [a.from, a.to])).toEqual([
      [
        [7, 45],
        [7.5, 45.5],
      ],
      [
        [7.5, 45.5],
        [7.02, 45],
      ],
    ]);
    await answer(...asked);
    asked = [];
    show(undo(moved));
    expect(asked).toEqual([]);
    expect(store.line()?.coordinates).toHaveLength(4);
  });

  it('never shows a late answer for a place left meanwhile', async () => {
    const h = drawn(2);
    show(h);
    show(move(h, 1, [7.3, 45]));
    const [old, now] = asked;
    await answer(now);
    await answer(old);
    expect(store.line()?.coordinates.at(-1)).toEqual([7.3, 45]);
  });

  it('comes back by the very same way, without asking for it', async () => {
    const h = outAndBack(drawn(2));
    show(h);
    expect(asked).toHaveLength(1);
    // Another way than the engine would choose downhill
    asked[0].answer({
      coordinates: [
        [7, 45],
        [7.005, 45.1],
        [7.01, 45],
      ],
      altitude_m: [600, 900, 700],
    });
    await flush();
    expect(store.line()?.altitude_m).toEqual([600, 900, 700, 900, 600]);
    expect(store.line()?.coordinates[3]).toEqual([7.005, 45.1]);
    // Also once the point it turns at is another one
    asked = [];
    show(move(h, 1, [7.02, 45]));
    expect(asked.map((a) => [a.from[0], a.to[0]])).toEqual([[7, 7.02]]);
  });

  it('opens a drawn route again without asking anything', () => {
    const route = plannedRouteDetail({
      sport: 'cycling',
      type: 'gravel_cycling',
      coordinates: [
        [7, 45],
        [7.005, 45.1],
        [7.01, 45],
        [7.02, 45],
      ],
      altitude_m: [600, 900, 700, null],
      drawing: [
        { lon: 7, lat: 45, straight: false, at: 0 },
        { lon: 7.01, lat: 45, straight: false, at: 2 },
        { lon: 7.02, lat: 45, straight: true, at: 3 },
      ],
    });
    const points = store.load(route);
    store.update(points, 'cycling', 'gravel_cycling');
    expect(asked).toEqual([]);
    expect(store.line()).toMatchObject({
      coordinates: route.coordinates,
      altitude_m: route.altitude_m,
      at: [0, 2, 3],
    });
    expect(points.map((p) => p.straight)).toEqual([false, false, true]);
    // Then as any other drawing
    store.update(points, 'hiking', null);
    expect(asked.map((a) => a.sport)).toEqual(['hiking']);
  });

  it('knows again the way back of a route opened again', () => {
    const there: [number, number][] = [
      [7, 45],
      [7.005, 45.1],
      [7.01, 45],
    ];
    const route = plannedRouteDetail({
      coordinates: [...there, there[1], there[0]],
      altitude_m: [600, 900, 700, 900, 600],
      drawing: [
        { lon: 7, lat: 45, straight: false, at: 0 },
        { lon: 7.01, lat: 45, straight: false, at: 2 },
        { lon: 7, lat: 45, straight: false, at: 4 },
      ],
    });
    const points = store.load(route);
    store.update(points, 'cycling', null);
    expect(store.line()?.coordinates).toEqual(route.coordinates);
    // The point it turns at moves: one way to ask for, not two
    show(move({ past: [], now: points, future: [] }, 1, [7.02, 45]));
    expect(asked.map((a) => [a.from[0], a.to[0]])).toEqual([[7, 7.02]]);
  });

  it('knows again a detour of the way back, by what was saved', () => {
    const route = plannedRouteDetail({
      coordinates: [
        [7, 45],
        [7.01, 45],
        [7.005, 45.1],
        [7, 45],
      ],
      altitude_m: [600, 700, 900, 600],
      drawing: [
        { lon: 7, lat: 45, straight: false, at: 0 },
        { lon: 7.01, lat: 45, straight: false, at: 1 },
        { lon: 7.005, lat: 45.1, straight: false, back: true, at: 2 },
        { lon: 7, lat: 45, straight: false, back: true, at: 3 },
      ],
    });
    const points = store.load(route);
    expect(points.map((p) => p.back)).toEqual([false, false, true, true]);
    store.update(points, 'cycling', null);
    expect(asked).toEqual([]);
    expect(store.line()?.coordinates).toEqual(route.coordinates);
  });

  it('asks at most four at a time, and not for what is not wanted any more', async () => {
    show(drawn(9));
    expect(asked).toHaveLength(4);
    await answer(asked[0]);
    expect(asked).toHaveLength(5);
    show(drawn(2));
    await answer(...asked.slice(1));
    expect(asked).toHaveLength(5);
    expect(store.line()?.coordinates).toHaveLength(2);
  });

  it('asks again for another sport, except the straight lines', async () => {
    const h = toggleStraight(drawn(3), 2);
    show(h);
    await flush();
    await answer(...asked);
    expect(store.line()).not.toBeNull();
    asked = [];
    show(h, 'hiking');
    expect(asked.map((a) => a.sport)).toEqual(['hiking']);
  });

  it('keeps the legs there are when the engine stops, and tries again only the others', async () => {
    show(drawn(3));
    await answer(asked[0]);
    asked[1].refuse(refused(503));
    await flush();
    expect(store.failed()).toEqual([{ leg: 1, why: 'unavailable' }]);
    expect(store.pending()).toBe(false);
    asked = [];
    store.retry();
    expect(asked).toHaveLength(1);
    await answer(asked[0]);
    expect(store.failed()).toEqual([]);
    expect(store.line()).not.toBeNull();
  });

  it('says which leg has no way, and does not ask for it again', async () => {
    const h = drawn(3);
    show(h);
    asked[0].refuse(refused(422, 'no_way'));
    asked[1].refuse(refused(422, 'outside_area'));
    await flush();
    expect(store.failed()).toEqual([
      { leg: 0, why: 'no_way' },
      { leg: 1, why: 'outside_area' },
    ]);
    asked = [];
    store.retry();
    expect(asked).toEqual([]);
    show(toggleStraight(toggleStraight(h, 1), 2));
    await flush();
    expect(store.line()).not.toBeNull();
  });

  it('refuses points too far apart by itself, also for a straight line', async () => {
    const far = add(add(EMPTY, [7, 45]), [7, 46], true);
    show(far);
    show(toggleStraight(far, 1));
    await flush();
    expect(store.failed()).toEqual([{ leg: 0, why: 'too_far' }]);
    expect(asked).toEqual([]);
  });
});
