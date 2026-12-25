// Types only: MapLibre itself is loaded on demand
import type { MapOptions, RasterSourceSpecification } from 'maplibre-gl';

/**
 * MapLibre runs a web worker from its own file, which it looks for next to its
 * module: once bundled it is not there. Its code comes into the map's lazy chunk
 * as text and runs from a Blob, which needs no server MIME type for .mjs files
 * and changes with the bundle's hash, so no stale worker survives an upgrade.
 */
let workerUrl: string | undefined;
async function maplibreWorkerUrl(): Promise<string> {
  if (!workerUrl) {
    const { default: source } = await import('maplibre-gl/dist/maplibre-gl-worker.mjs', {
      with: { loader: 'text' },
    });
    workerUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  }
  return workerUrl;
}

/** MapLibre, loaded only when a map is shown, so the other pages stay light. */
export async function loadMapLibre(): Promise<typeof import('maplibre-gl')> {
  const [maplibre, worker] = await Promise.all([import('maplibre-gl'), maplibreWorkerUrl()]);
  maplibre.setWorkerUrl(worker);
  return maplibre;
}

/**
 * The map under every drawing. OpenStreetMap's raster tiles: free for light
 * use, with the attribution shown. The tile server sees which area is displayed.
 */
export function baseSource(): RasterSourceSpecification {
  return {
    type: 'raster',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  };
}

/**
 * How every map is moved, inside a page that scrolls: a pinch on the trackpad, or ⌘/Ctrl and
 * the wheel, zoom; the wheel alone and one finger go on scrolling the page, and MapLibre
 * says on the map what to do. On a phone the map takes two fingers.
 */
export const MAP_GESTURES = {
  cooperativeGestures: true,
  locale: {
    'NavigationControl.ZoomIn': 'Ingrandisci',
    'NavigationControl.ZoomOut': 'Rimpicciolisci',
    'NavigationControl.ResetBearing': 'Riporta il nord in alto',
    'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + rotella per ingrandire la mappa',
    'CooperativeGesturesHandler.MacHelpText': '⌘ + scorrimento per ingrandire la mappa',
    'CooperativeGesturesHandler.MobileHelpText': 'Usa due dita per spostare la mappa',
  },
} satisfies Partial<MapOptions>;
