/**
 * The framing of a photo in a square frame, as plain arithmetic.
 *
 * Positions on the photo are in its own pixels; positions and movements in the
 * frame are fractions of its side (0 to 1). So nothing here depends on how large
 * the frame is on the screen, and the same numbers cut the saved photo.
 */
export interface Size {
  width: number;
  height: number;
}

/** `zoom` 1 shows the largest square that fits the photo; `x` and `y` are the photo's point in the middle of the frame. */
export interface Crop {
  zoom: number;
  x: number;
  y: number;
}

/** The square of the photo that the frame shows, from its top left corner. */
export interface Area {
  x: number;
  y: number;
  side: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

const CENTRE = { x: 0.5, y: 0.5 };

/** The whole photo as far as a square allows, centred. */
export function start(size: Size): Crop {
  return { zoom: MIN_ZOOM, x: size.width / 2, y: size.height / 2 };
}

export function area(size: Size, crop: Crop): Area {
  const side = sideOf(size, crop.zoom);
  return { x: crop.x - side / 2, y: crop.y - side / 2, side };
}

/** The photo dragged by `dx`, `dy`: towards the right, the frame shows what was on the left. */
export function move(size: Size, crop: Crop, dx: number, dy: number): Crop {
  const side = sideOf(size, crop.zoom);
  return inside(size, { ...crop, x: crop.x - dx * side, y: crop.y - dy * side });
}

/** Another zoom, with the point of the photo at `at` in the frame staying there (as far as the edges allow). */
export function zoomTo(size: Size, crop: Crop, zoom: number, at = CENTRE): Crop {
  const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  const change = sideOf(size, crop.zoom) - sideOf(size, next);
  return inside(size, {
    zoom: next,
    x: crop.x + (at.x - 0.5) * change,
    y: crop.y + (at.y - 0.5) * change,
  });
}

function sideOf(size: Size, zoom: number): number {
  return Math.min(size.width, size.height) / zoom;
}

/** Moved back so that the photo covers the whole frame. */
function inside(size: Size, crop: Crop): Crop {
  const half = sideOf(size, crop.zoom) / 2;
  return {
    zoom: crop.zoom,
    x: clamp(crop.x, half, size.width - half),
    y: clamp(crop.y, half, size.height - half),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
