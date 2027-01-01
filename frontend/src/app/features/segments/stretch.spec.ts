import { syntheticTrack } from '../../../testing/track';
import { distances, moveEnd, stretchBetween } from './stretch';

describe('stretchBetween', () => {
  /** Points 10 m apart. */
  const along = Array.from({ length: 1000 }, (_, i) => i * 10);

  it('is the stretch between two places passed once', () => {
    expect(stretchBetween(along, [100], [200])).toEqual({ from: 100, to: 200 });
  });

  it('follows the way it was travelled, also when touched in the other order', () => {
    expect(stretchBetween(along, [200], [100])).toEqual({ from: 100, to: 200 });
  });

  it('is of the first lap on laps, though a later one was a little shorter', () => {
    expect(stretchBetween(along, [100, 400, 700], [150, 449, 748])).toEqual({ from: 100, to: 150 });
  });

  it('goes over the start of the lap when the end comes before it', () => {
    expect(stretchBetween(along, [250, 550], [20, 320, 620])).toEqual({ from: 250, to: 320 });
  });

  it('does not go to the turning point and back', () => {
    // Out by 100 and 300, back by 700 and 900
    expect(stretchBetween(along, [100, 900], [300, 700])).toEqual({ from: 100, to: 300 });
    expect(stretchBetween(along, [300, 700], [100, 900])).toEqual({ from: 700, to: 900 });
    expect(stretchBetween(along, [450, 550], [100, 890])).toEqual({ from: 550, to: 890 });
  });

  it('is nothing between a place and itself', () => {
    expect(stretchBetween(along, [100], [102])).toBeNull();
    expect(stretchBetween(along, [100, 500], [102, 501])).toBeNull();
  });
});

describe('moveEnd', () => {
  const along = distances(syntheticTrack(100));

  it('moves an end, inside the track and never over the other', () => {
    expect(moveEnd(along, { from: 20, to: 60 }, 'from', 50)).toEqual({ from: 25, to: 60 });
    expect(moveEnd(along, { from: 20, to: 98 }, 'to', 50)).toEqual({ from: 20, to: 99 });
    expect(moveEnd(along, { from: 20, to: 24 }, 'from', 50)).toEqual({ from: 20, to: 24 });
  });
});
