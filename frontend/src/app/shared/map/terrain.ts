import { Injectable } from '@angular/core';

import { TERRAIN_TILE_PX, TERRAIN_TILES } from './terrain-tiles';

/** One pixel is about 13 m in the Alps: finer than the data under it. */
const ZOOM = 13;
const TIMEOUT_MS = 10_000;
/** About 220 km of straight lines. */
const MAX_KEPT = 64;

/** Metres, from the three colours of a terrain tile. */
export function terrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** The tile a place is in, and its pixel there. */
export function pixelOf([lon, lat]: readonly [number, number]): {
  x: number;
  y: number;
  px: number;
  py: number;
} {
  const n = 2 ** ZOOM;
  const phi = (lat * Math.PI) / 180;
  const limit = (v: number) => Math.min(Math.max(v, 0), n * TERRAIN_TILE_PX - 1);
  const east = limit(Math.floor(((lon + 180) / 360) * n * TERRAIN_TILE_PX));
  const south = limit(
    Math.floor(((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * n * TERRAIN_TILE_PX),
  );
  return {
    x: Math.floor(east / TERRAIN_TILE_PX),
    y: Math.floor(south / TERRAIN_TILE_PX),
    px: east % TERRAIN_TILE_PX,
    py: south % TERRAIN_TILE_PX,
  };
}

/**
 * The altitude of places, from the terrain tiles of the 3D view: for the straight lines, of
 * which the routing engine knows nothing. The tile server sees the area, not the places.
 */
@Injectable({ providedIn: 'root' })
export class Terrain {
  private readonly tiles = new Map<string, Promise<Uint8ClampedArray | null>>();

  /** Null where the tile cannot be had. */
  async elevations(places: readonly (readonly [number, number])[]): Promise<(number | null)[]> {
    const pixels = places.map(pixelOf);
    const tiles = new Map(pixels.map(({ x, y }) => [`${x}/${y}`, this.tile(x, y)]));
    const loaded = new Map(
      await Promise.all([...tiles].map(async ([key, tile]) => [key, await tile] as const)),
    );
    return pixels.map(({ x, y, px, py }) => {
      const data = loaded.get(`${x}/${y}`);
      const i = (py * TERRAIN_TILE_PX + px) * 4;
      return data ? Math.round(terrarium(data[i], data[i + 1], data[i + 2]) * 10) / 10 : null;
    });
  }

  private tile(x: number, y: number): Promise<Uint8ClampedArray | null> {
    const key = `${x}/${y}`;
    const kept = this.tiles.get(key);
    if (kept) {
      return kept;
    }
    const [oldest] = this.tiles.keys();
    if (this.tiles.size >= MAX_KEPT) {
      this.tiles.delete(oldest);
    }
    const tile = this.pixels(
      TERRAIN_TILES.replace('{z}', String(ZOOM)).replace('{x}/{y}', key),
    ).catch((error: unknown) => {
      console.error('A terrain tile could not be loaded', error);
      // Asked again the next time
      this.tiles.delete(key);
      return null;
    });
    this.tiles.set(key, tile);
    return tile;
  }

  /** The colours of an image, apart so a test can give its own: jsdom has no canvas. */
  protected async pixels(url: string): Promise<Uint8ClampedArray> {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      throw new Error(`The tile answered ${response.status}`);
    }
    // The colours are numbers here: nothing may correct them
    const image = await createImageBitmap(await response.blob(), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    image.close();
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  }
}
