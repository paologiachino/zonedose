import { Injectable, signal } from '@angular/core';

// Types only: MapLibre itself is loaded on demand
import type {
  IControl,
  Map as MapLibreMap,
  RasterSourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';

/** The maps under the drawings, in the order of the menu. */
export const MAP_STYLES = [
  { id: 'standard', label: 'Standard' },
  { id: 'hiking', label: 'Escursioni' },
  { id: 'cycling', label: 'Bici' },
  { id: 'winter', label: 'Inverno' },
  { id: 'topo', label: 'Topografica' },
] as const;
export type MapStyleId = (typeof MAP_STYLES)[number]['id'];

const KEY = 'zonedose.map-style';

/** The style of every map: one choice, kept in the browser. */
@Injectable({ providedIn: 'root' })
export class MapStyleChoice {
  readonly chosen = signal<MapStyleId>(read());

  choose(id: string): void {
    const style = MAP_STYLES.find((s) => s.id === id);
    if (style) {
      this.chosen.set(style.id);
      write(style.id);
    }
  }
}

// localStorage can be unavailable (private mode, blocked storage): the choice then lasts as
// long as the page.
function read(): MapStyleId {
  try {
    const kept = globalThis.localStorage?.getItem(KEY);
    return MAP_STYLES.find((s) => s.id === kept)?.id ?? 'standard';
  } catch {
    return 'standard';
  }
}

function write(id: MapStyleId): void {
  try {
    globalThis.localStorage?.setItem(KEY, id);
  } catch {
    // see read
  }
}

const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Images from a tile server. Each provider sees which area is displayed. */
const RASTER: Partial<Record<MapStyleId, RasterSourceSpecification>> = {
  // Free for light use, with the credit shown
  standard: {
    type: 'raster',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 19,
    attribution: OSM,
  },
  // CC-BY-SA; volunteers' servers
  topo: {
    type: 'raster',
    tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 17,
    attribution: `${OSM}, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)`,
  },
};

/** Maptoolkit's vector styles, under its Community License: docs/superpowers/specs/2026-12-27-map-styles-design.md. */
const maptoolkit = (id: MapStyleId) => `https://styles.maptoolkit.org/${id}.json`;
const STYLE_TIMEOUT_MS = 10_000;

/** What is of the map under the drawings has this before its name, so it can be told apart. */
const BASE = 'base:';

/** The map under the drawings; it fails when the provider does not answer. */
export async function baseStyle(id: MapStyleId): Promise<StyleSpecification> {
  const raster = RASTER[id];
  if (raster) {
    return {
      version: 8,
      sources: { [BASE + id]: raster },
      layers: [{ id: BASE + id, type: 'raster', source: BASE + id }],
    };
  }
  const response = await fetch(maptoolkit(id), {
    signal: AbortSignal.timeout(STYLE_TIMEOUT_MS),
    referrerPolicy: 'strict-origin-when-cross-origin',
  });
  if (!response.ok) {
    throw new Error(`The style answered ${response.status}`);
  }
  const { glyphs, sprite, sky, light, sources, layers } =
    (await response.json()) as StyleSpecification;
  return {
    version: 8,
    ...(glyphs && { glyphs }),
    ...(sprite && { sprite }),
    ...(sky && { sky }),
    ...(light && { light }),
    sources: Object.fromEntries(Object.entries(sources).map(([name, s]) => [BASE + name, s])),
    layers: layers.map((layer) => ({
      ...layer,
      id: BASE + layer.id,
      ...('source' in layer && { source: BASE + layer.source }),
    })) as StyleSpecification['layers'],
  };
}

/** The drawings of a map, over another map under them. */
export function overBase(
  base: StyleSpecification,
  drawings: Pick<StyleSpecification, 'sources' | 'layers' | 'terrain'>,
): StyleSpecification {
  const own = (name: string) => !name.startsWith(BASE);
  return {
    ...base,
    sources: {
      ...base.sources,
      ...Object.fromEntries(Object.entries(drawings.sources).filter(([name]) => own(name))),
    },
    layers: [...base.layers, ...drawings.layers.filter((layer) => own(layer.id))],
    ...(drawings.terrain && { terrain: drawings.terrain }),
  };
}

/** The style a map starts with: the one chosen, or the standard one when it cannot be had. */
export async function firstBase(
  id: MapStyleId,
): Promise<{ id: MapStyleId; base: StyleSpecification }> {
  try {
    return { id, base: await baseStyle(id) };
  } catch (error) {
    console.error('The map style could not be loaded', error);
    return { id: 'standard', base: await baseStyle('standard') };
  }
}

/** Maptoolkit's logo, which its licence wants on the map, always in full: above the credit, however long that is. */
class MaptoolkitLogo implements IControl {
  private element?: HTMLElement;

  onAdd(): HTMLElement {
    const link = document.createElement('a');
    link.href = 'https://www.maptoolkit.org/';
    link.target = '_blank';
    link.rel = 'noopener';
    link.className = 'maplibregl-ctrl';
    const image = document.createElement('img');
    image.src = '/images/maptoolkit.png';
    image.alt = 'Maptoolkit';
    image.style.height = '24px';
    link.append(image);
    this.element = link;
    return link;
  }

  onRemove(): void {
    this.element?.remove();
  }
}

/**
 * Changes the map under the drawings of a map. The answer is whether it is the one asked for:
 * false, and nothing changed, when it cannot be had. `changed` is called once it is drawn.
 */
export function styleSwitcher(
  map: MapLibreMap,
  start: MapStyleId,
  changed: (id: MapStyleId) => void = () => undefined,
): (id: MapStyleId) => Promise<boolean> {
  let current = start;
  let asked = 0;
  let removed = false;
  const logo = new MaptoolkitLogo();
  const credit = (id: MapStyleId) => {
    const wanted = RASTER[id] === undefined;
    if (wanted && !map.hasControl(logo)) {
      map.addControl(logo, 'bottom-right');
    } else if (!wanted && map.hasControl(logo)) {
      map.removeControl(logo);
    }
  };
  credit(start);
  // A style cannot be changed before the first one is there
  const loaded = new Promise<void>((done) => void map.once('load', () => done()));
  void map.once('remove', () => (removed = true));

  return async (id) => {
    const request = ++asked;
    if (id === current) {
      return true;
    }
    let base: StyleSpecification;
    try {
      [base] = await Promise.all([baseStyle(id), loaded]);
    } catch (error) {
      console.error('The map style could not be loaded', error);
      // Of a choice already changed, nothing to say
      return request !== asked;
    }
    if (removed || request !== asked) {
      return true;
    }
    map.setStyle(overBase(base, map.getStyle()));
    current = id;
    credit(id);
    changed(id);
    return true;
  };
}
