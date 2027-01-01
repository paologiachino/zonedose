import {
  add,
  closeLoop,
  EMPTY,
  History,
  insert,
  MAX_POINTS,
  move,
  outAndBack,
  pointLabel,
  pointSign,
  redo,
  remove,
  rename,
  reorder,
  toggleStraight,
  undo,
} from './drawing';

const places = (h: History) => h.now.map((p) => p.lon);
const straight = (h: History) => h.now.map((p) => p.straight);
const drawn = (count: number) =>
  Array.from({ length: count }, (_, i) => i + 1).reduce((h, lon) => add(h, [lon, 45]), EMPTY);

describe('drawing', () => {
  it('undoes and does again every change', () => {
    const three = drawn(3);
    const changes: ((h: History) => History)[] = [
      (h) => add(h, [9, 45]),
      (h) => insert(h, 0, [9, 45]),
      (h) => move(h, 1, [9, 45]),
      (h) => remove(h, 1),
      (h) => toggleStraight(h, 1),
      (h) => closeLoop(h),
      (h) => outAndBack(h),
    ];
    for (const change of changes) {
      const changed = change(three);
      expect(changed.now).not.toEqual(three.now);
      expect(undo(changed).now).toEqual(three.now);
      expect(redo(undo(changed)).now).toEqual(changed.now);
    }
    expect(undo(EMPTY)).toBe(EMPTY);
    expect(redo(three)).toBe(three);
  });

  it('forgets what was undone after a new change', () => {
    const h = add(undo(drawn(3)), [9, 45]);
    expect(places(h)).toEqual([1, 2, 9]);
    expect(h.future).toEqual([]);
  });

  it('puts a point in the leg touched, which stays what it was', () => {
    const h = toggleStraight(drawn(3), 2);
    expect(places(insert(h, 0, [9, 45]))).toEqual([1, 9, 2, 3]);
    expect(places(insert(h, 1, [9, 45]))).toEqual([1, 2, 9, 3]);
    expect(straight(insert(h, 1, [9, 45]))).toEqual([false, false, true, true]);
    expect(insert(h, 2, [9, 45])).toBe(h);
  });

  it('gives every point a name of its own', () => {
    const ids = outAndBack(insert(drawn(4), 1, [9, 45])).now.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('removes the first, the last and the only one', () => {
    const h = toggleStraight(drawn(3), 1);
    expect(places(remove(h, 0))).toEqual([2, 3]);
    // No leg ends at what is now the first
    expect(straight(remove(h, 0))).toEqual([false, false]);
    expect(places(remove(h, 2))).toEqual([1, 2]);
    expect(remove(drawn(1), 0).now).toEqual([]);
    expect(remove(h, 3)).toBe(h);
  });

  it('puts a point in another place of the order', () => {
    const h = toggleStraight(drawn(4), 2);
    expect(places(reorder(h, 0, 2))).toEqual([2, 3, 1, 4]);
    expect(places(reorder(h, 3, 0))).toEqual([4, 1, 2, 3]);
    expect(straight(reorder(h, 2, 1))).toEqual([false, true, false, false]);
    // No leg ends at the first
    expect(straight(reorder(h, 2, 0))).toEqual([false, false, false, false]);
    expect(undo(reorder(h, 0, 2)).now).toEqual(h.now);
    for (const [from, to] of [
      [1, 1],
      [4, 0],
      [0, 4],
      [0, -1],
    ]) {
      expect(reorder(h, from, to)).toBe(h);
    }
  });

  it('has a way back only between the same two points after a change of order', () => {
    const h = outAndBack(drawn(3));
    expect(reorder(h, 0, 1).now.map((p) => p.back ?? false)).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(reorder(h, 4, 3).now.map((p) => p.back ?? false)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('makes a detour of the way back with a new point dragged into it', () => {
    const h = add(outAndBack(drawn(3)), [9, 45]);
    const back = (h: History) => h.now.map((p) => p.back ?? false);
    expect(back(h)).toEqual([false, false, false, true, true, false]);
    expect(back(reorder(h, 5, 4))).toEqual([false, false, false, true, true, true]);
    expect(back(reorder(h, 5, 3))).toEqual([false, false, false, true, true, true]);
    // On the way out it is one more point
    expect(back(reorder(h, 5, 1))).toEqual([false, false, false, false, true, true]);
  });

  it('has letters at the ends and numbers between them', () => {
    expect([0, 1, 2, 3].map((i) => pointSign(i, 4))).toEqual(['A', '1', '2', 'B']);
    expect(pointSign(0, 1)).toBe('A');
    expect([0, 1, 2].map((i) => pointLabel(i, 3))).toEqual(['Partenza A', 'Punto 1', 'Arrivo B']);
  });

  it('keeps the name of a point only where it is', () => {
    const names = (h: History) => h.now.map((p) => p.name);
    const h = add(add(EMPTY, [1, 45], false, 'Hut'), [2, 45], false, 'Lake');
    expect(names(outAndBack(h))).toEqual(['Hut', 'Lake', 'Hut']);
    expect(names(closeLoop(h))).toEqual(['Hut', 'Lake', 'Hut']);
    expect(names(reorder(h, 0, 1))).toEqual(['Lake', 'Hut']);
    // A new point is not where the end of its leg is
    expect(names(insert(h, 0, [1.5, 45]))).toEqual(['Hut', undefined, 'Lake']);
    expect(names(move(h, 0, [3, 45]))).toEqual([undefined, 'Lake']);
    expect(names(rename(h, 0, 'Pass'))).toEqual(['Pass', 'Lake']);
  });

  it('counts no change where there is none', () => {
    const h = drawn(2);
    expect(move(h, 1, [2, 45])).toBe(h);
    expect(move(h, 5, [2, 45])).toBe(h);
    expect(toggleStraight(h, 0)).toBe(h);
  });

  it('goes back to the start once', () => {
    const loop = closeLoop(drawn(3));
    expect(places(loop)).toEqual([1, 2, 3, 1]);
    expect(closeLoop(loop)).toBe(loop);
    expect(closeLoop(drawn(1)).now).toHaveLength(1);
  });

  it('goes back through the same points, straight where it was', () => {
    const h = outAndBack(toggleStraight(drawn(3), 1));
    expect(places(h)).toEqual([1, 2, 3, 2, 1]);
    expect(straight(h)).toEqual([false, true, false, false, true]);
    expect(outAndBack(drawn(1)).now).toHaveLength(1);
  });

  it('turns twice without losing which way each leg was asked', () => {
    const back = (h: History) => h.now.map((p) => p.back ?? false);
    const once = outAndBack(drawn(3));
    expect(back(once)).toEqual([false, false, false, true, true]);
    expect(back(outAndBack(once)).slice(5)).toEqual([false, false, true, true]);
    // Both halves of a leg go on being the way back
    expect(back(insert(once, 2, [9, 45]))).toEqual([false, false, false, true, true, true]);
  });

  it('stops at the most points a route can have', () => {
    const full = drawn(MAX_POINTS);
    expect(full.now).toHaveLength(MAX_POINTS);
    expect(add(full, [9, 45])).toBe(full);
    expect(insert(full, 0, [9, 45])).toBe(full);
    expect(closeLoop(full)).toBe(full);
    const half = drawn(51);
    expect(outAndBack(half)).toBe(half);
    expect(outAndBack(drawn(50)).now).toHaveLength(99);
  });
});
