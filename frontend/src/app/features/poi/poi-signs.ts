import { CORAL, CORAL_DEEP, NAVY, WHITE } from '../../shared/charts/palette';
import type { PoiKind } from './poi.service';
import type { MapPoi } from './poi.store';

/**
 * The signs of the points of interest: a drop, whose tip is on the place, so that they are never
 * taken for the points of a route, which are circles with a number. The symbol says what it is, the
 * colours whose. Drawn in the page: text and symbols of the map would need fonts and images from
 * one more server.
 */
const PREFIX = 'poi-';
/** Drawn finer than the screen, for the ones with many pixels. */
const RATIO = 3;

/** The drop, with its tip at 0,0; the symbols are around the middle of its head. */
export const DROP = 'M0 0C-3-6-13-11-13-20A13 13 0 1 1 13-20C13-11 3-6 0 0Z';
/** Pixels from the tip up to the middle of the head, which is what a finger aims at. */
export const HEAD = 20;
/** The box around a drop, with its edge: half its width, its height, and what is under the tip. */
const BOX = { half: 15, over: 35, under: 1 };
export const VIEW_BOX = [-BOX.half, -BOX.over, 2 * BOX.half, BOX.over + BOX.under].join(' ');

export interface SignSymbol {
  /** Drawn with a line. */
  line?: string;
  /** Filled. */
  fill?: string;
}
export const SYMBOLS: Record<PoiKind | 'new', SignSymbol> = {
  // A flag
  destination: { line: 'M-3.5 7V-7', fill: 'M-3.5-7H6L3.5-3.5 6 0H-3.5Z' },
  home: { fill: 'M0-7L7.5-.5H5.5V6H2V1.5H-2V6H-5.5V-.5H-7.5Z' },
  // A bed: huts and bivouacs, with somebody or not
  hut: {
    line: 'M-7.5-5V5.5M-7.5 2.5H7.5V5.5M7.5 2.5V0A2.5 2.5 0 0 0 5-2.5H-1V2.5',
    fill: 'M-6-1A1.7 1.7 0 1 1-2.6-1A1.7 1.7 0 1 1-6-1Z',
  },
  // Two crests, and the way between them
  pass: { line: 'M-7.5 5L-4-5 0 2 4-5 7.5 5' },
  peak: { fill: 'M0-7L7.5 5.5H-7.5Z' },
  lake: {
    line: 'M-7-2.5C-4.6-5-2.4-5 0-2.5S4.6 0 7-2.5M-7 3C-4.6 .5-2.4 .5 0 3S4.6 5.5 7 3',
  },
  // Binoculars
  viewpoint: {
    fill: 'M-4.8-6H-2.6L-1.2-2H1.2L2.6-6H4.8L7.6 2.5A3.4 3.4 0 1 1 1 3.4H-1A3.4 3.4 0 1 1-7.6 2.5Z',
  },
  // A place just touched, to save
  new: { line: 'M0-6V6M-6 0H6' },
};

export interface SignColours {
  drop: string;
  edge: string;
  symbol: string;
}
export const COLOURS: Record<MapPoi['source'] | 'new', SignColours> = {
  mine: { drop: CORAL, edge: WHITE, symbol: WHITE },
  shared: { drop: WHITE, edge: CORAL, symbol: CORAL_DEEP },
  osm: { drop: WHITE, edge: NAVY, symbol: NAVY },
  new: { drop: NAVY, edge: WHITE, symbol: WHITE },
};

/** The name of the sign of a point of interest. */
export function signOf(poi: Pick<MapPoi, 'source' | 'kind'>): string {
  return `${PREFIX}${poi.source}-${poi.kind}`;
}

/** What an image with this name is; null when it is not one of ours. */
export function signNamed(name: string): { colours: SignColours; symbol: SignSymbol } | null {
  const [source, kind] = name.startsWith(PREFIX) ? name.slice(PREFIX.length).split('-') : [];
  return source && kind && Object.hasOwn(COLOURS, source) && Object.hasOwn(SYMBOLS, kind)
    ? { colours: COLOURS[source as MapPoi['source']], symbol: SYMBOLS[kind as PoiKind] }
    : null;
}

/** The image with this name, for the map; null when it is not one of ours, or cannot be drawn. */
export function drawSign(name: string): { image: ImageData; pixelRatio: number } | null {
  const sign = signNamed(name);
  const context =
    sign && document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) {
    return null;
  }
  const width = 2 * BOX.half * RATIO;
  const height = (BOX.over + BOX.under) * RATIO;
  context.canvas.width = width;
  context.canvas.height = height;
  context.translate(width / 2, height - BOX.under * RATIO);
  context.scale(RATIO, RATIO);
  const { colours, symbol } = sign;
  const drop = new Path2D(DROP);
  context.fillStyle = colours.drop;
  context.fill(drop);
  context.lineWidth = 2;
  context.strokeStyle = colours.edge;
  context.stroke(drop);
  context.translate(0, -HEAD);
  context.fillStyle = context.strokeStyle = colours.symbol;
  context.lineCap = context.lineJoin = 'round';
  if (symbol.line) {
    context.stroke(new Path2D(symbol.line));
  }
  if (symbol.fill) {
    context.fill(new Path2D(symbol.fill));
  }
  return { image: context.getImageData(0, 0, width, height), pixelRatio: RATIO };
}
