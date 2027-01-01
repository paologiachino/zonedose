// Types only: MapLibre itself is loaded on demand
import type { GeoJSONSource, Map as MapLibreMap, Popup, PopupOptions } from 'maplibre-gl';

import { drawSign, HEAD, signOf } from './poi-signs';
import type { MapPoi } from './poi.store';

export interface PoiLayer {
  show(pois: readonly MapPoi[]): void;
  /** Whether there is a sign there. */
  at(point: { x: number; y: number }): boolean;
  /** A touch on the map. True when it was on a sign, which is then picked. */
  press(point: { x: number; y: number }): boolean;
}

const POI = 'poi';
/** Pixels around a touch that still hit a sign, on top of its own size. */
const HIT = 5;
/**
 * From here on they are on the map, about 17 km wide on a computer and 5 on a phone: from farther
 * they would cover each other, and the map.
 */
export const POI_ZOOM = 12;
/** Which is drawn over the others. */
const ORDER = { osm: 0, shared: 1, mine: 2 };

/** For the popup with the name: beside the drop, wherever it opens. */
export const NAME_OFFSET: PopupOptions['offset'] = {
  center: [0, 0],
  bottom: [0, -36],
  'bottom-left': [0, -36],
  'bottom-right': [0, -36],
  top: [0, 6],
  'top-left': [0, 6],
  'top-right': [0, 6],
  left: [16, -20],
  right: [-16, -20],
};

/** Draws the points of interest on a map, under its layer `before` if given. */
export function installPoiLayer(
  map: MapLibreMap,
  {
    before,
    name,
    pick,
    far,
    always = false,
  }: {
    before?: string;
    name: Popup;
    pick: (key: string) => void;
    /** Whether the map is too far for them: at once, and at every change. */
    far: (far: boolean) => void;
    /** Few enough to be on the map from any distance. */
    always?: boolean;
  },
): PoiLayer {
  type Data = Extract<Parameters<GeoJSONSource['setData']>[0], object>;
  let data: Data = { type: 'FeatureCollection', features: [] };

  // Asked for by the map when it needs one, also after another style took them away
  map.setMissingStyleImageResolver((id) => {
    const sign = drawSign(id);
    if (sign && !map.hasImage(id)) {
      map.addImage(id, sign.image, { pixelRatio: sign.pixelRatio });
    }
  });
  map.once('load', () => {
    map.addSource(POI, { type: 'geojson', data });
    map.addLayer(
      {
        id: POI,
        type: 'symbol',
        source: POI,
        minzoom: always ? 0 : POI_ZOOM,
        layout: {
          'icon-image': ['get', 'sign'],
          'icon-anchor': 'bottom',
          // The pixel under the tip
          'icon-offset': [0, 1],
          'icon-allow-overlap': true,
          'symbol-sort-key': ['get', 'order'],
        },
      },
      before,
    );
  });

  let wasFar: boolean | null = null;
  const measure = () => {
    const isFar = !always && map.getZoom() < POI_ZOOM;
    if (isFar !== wasFar) {
      wasFar = isFar;
      far(isFar);
    }
  };
  measure();
  map.on('zoom', measure);

  // Its name beside the pointer; a finger has none, and reads it in the card
  if (globalThis.matchMedia?.('(hover: hover)').matches) {
    let cursor: string | null = null;
    map.on('mousemove', POI, (event) => {
      cursor ??= map.getCanvas().style.cursor;
      map.getCanvas().style.cursor = 'pointer';
      const found = event.features?.[0];
      if (found?.geometry.type === 'Point') {
        name
          .setLngLat(found.geometry.coordinates as [number, number])
          .setText(String(found.properties['name']))
          .addTo(map);
      }
    });
    map.on('mouseleave', POI, () => {
      map.getCanvas().style.cursor = cursor ?? '';
      cursor = null;
      name.remove();
    });
  }

  const nearest = ({ x, y }: { x: number; y: number }) => {
    if (!map.getLayer(POI)) {
      return undefined;
    }
    const near = map
      .queryRenderedFeatures(
        [
          [x - HIT, y - HIT],
          [x + HIT, y + HIT],
        ],
        { layers: [POI] },
      )
      .flatMap(({ geometry, properties }) => {
        if (geometry.type !== 'Point') {
          return [];
        }
        const at = geometry.coordinates as [number, number];
        const pixel = map.project(at);
        const head = pixel.y - HEAD;
        return [{ properties, far: Math.hypot(pixel.x - x, head - y) }];
      });
    // Of two in the same place, the one drawn on top, which comes first
    return near.sort((a, b) => a.far - b.far)[0];
  };

  return {
    show: (pois) => {
      data = {
        type: 'FeatureCollection',
        features: pois.map((p) => ({
          type: 'Feature',
          properties: { key: p.key, name: p.name, sign: signOf(p), order: ORDER[p.source] },
          geometry: { type: 'Point', coordinates: p.at },
        })),
      };
      (map.getSource(POI) as GeoJSONSource | undefined)?.setData(data);
    },
    at: (point) => nearest(point) !== undefined,
    press: (point) => {
      const found = nearest(point);
      if (!found) {
        return false;
      }
      pick(String(found.properties['key']));
      return true;
    },
  };
}
