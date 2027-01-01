import { waysBack } from './way-back';

const [A, B, C, D]: [number, number][] = [
  [7.3, 45.7],
  [7.31, 45.7],
  [7.32, 45.71],
  [7.33, 45.7],
];

describe('waysBack', () => {
  it('finds nothing on a way gone once, also a loop', () => {
    expect(waysBack([])).toEqual([]);
    expect(waysBack([[A, B, C, D]])).toEqual([]);
    expect(waysBack([[A, B, C, A]])).toEqual([]);
  });

  it('finds the whole way back, in one piece also across the legs', () => {
    expect(waysBack([[A, B, C, B, A]])).toEqual([[C, B, A]]);
    expect(
      waysBack([
        [A, B],
        [B, C],
        [C, B],
        [B, A],
      ]),
    ).toEqual([[C, B, A]]);
  });

  it('finds only the part that is the same', () => {
    expect(waysBack([[A, B, C, B, D]])).toEqual([[C, B]]);
    // Two separate pieces, with another way between them
    expect(waysBack([[A, B, C, D, C, A, B, A]])).toEqual([
      [D, C],
      [B, A],
    ]);
  });

  it('has the detours of what is known to be the way back, in one piece with the rest', () => {
    const detour: [number, number] = [7.315, 45.72];
    const legs = [
      [A, B, C, D],
      [D, C, detour],
      [detour, B, A],
    ];
    expect(waysBack(legs)).toEqual([
      [D, C],
      [B, A],
    ]);
    expect(waysBack(legs, [false, true, true])).toEqual([[D, C, detour, B, A]]);
  });

  it('takes a second lap for what it is', () => {
    expect(waysBack([[A, B, C, A, B, C, A]])).toEqual([]);
  });

  it('is not broken by a place there twice, and joins no line to the next', () => {
    expect(waysBack([[A, B, B, C, C, B, B, A]])).toEqual([[C, B, A]]);
    // Between them there is no way yet
    expect(
      waysBack([
        [A, B],
        [C, D],
        [D, C],
        [B, A],
      ]),
    ).toEqual([
      [D, C],
      [B, A],
    ]);
  });
});
