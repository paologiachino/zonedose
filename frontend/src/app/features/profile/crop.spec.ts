import { area, Crop, move, Size, start, zoomTo } from './crop';

const WIDE: Size = { width: 400, height: 200 };
const TALL: Size = { width: 200, height: 1000 };

describe('crop', () => {
  it('starts with the largest centred square', () => {
    expect(area(WIDE, start(WIDE))).toEqual({ x: 100, y: 0, side: 200 });
    expect(area(TALL, start(TALL))).toEqual({ x: 0, y: 400, side: 200 });
  });

  it('moves with the pointer: a photo dragged right shows what is on its left', () => {
    // A quarter of the frame is 50 of the 200 pixels it shows
    expect(area(WIDE, move(WIDE, start(WIDE), 0.25, 0))).toEqual({ x: 50, y: 0, side: 200 });
  });

  it('moves less of the photo when zoomed in', () => {
    const zoomed = zoomTo(WIDE, start(WIDE), 2);
    expect(area(WIDE, zoomed)).toEqual({ x: 150, y: 50, side: 100 });
    expect(area(WIDE, move(WIDE, zoomed, 0.25, 0.25))).toEqual({ x: 125, y: 25, side: 100 });
  });

  it.each([
    ['right and down', 9, 9, { x: 0, y: 0, side: 200 }],
    ['left and up', -9, -9, { x: 200, y: 0, side: 200 }],
  ])('never leaves an empty edge when dragged far %s', (_label, dx, dy, expected) => {
    expect(area(WIDE, move(WIDE, start(WIDE), dx, dy))).toEqual(expected);
  });

  it('keeps the zoom between 1 and 4', () => {
    expect(zoomTo(WIDE, start(WIDE), 0.2).zoom).toBe(1);
    expect(zoomTo(WIDE, start(WIDE), 50).zoom).toBe(4);
    expect(area(WIDE, zoomTo(WIDE, start(WIDE), 50)).side).toBe(50);
  });

  it('keeps the point under the pointer still while zooming', () => {
    const at = { x: 0.75, y: 0.25 };
    const pointAt = (crop: Crop) => {
      const { x, y, side } = area(WIDE, crop);
      return [x + at.x * side, y + at.y * side];
    };
    const before = start(WIDE);
    expect(pointAt(zoomTo(WIDE, before, 2, at))).toEqual(pointAt(before));
  });

  it('comes back inside the photo when zooming out near an edge', () => {
    const corner = move(WIDE, zoomTo(WIDE, start(WIDE), 4), 9, 9);
    expect(area(WIDE, corner)).toEqual({ x: 0, y: 0, side: 50 });
    expect(area(WIDE, zoomTo(WIDE, corner, 1))).toEqual({ x: 0, y: 0, side: 200 });
  });
});
