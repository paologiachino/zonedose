import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';

// Types only: MapLibre itself is loaded on demand
import type { GeoJSONSource, MapMouseEvent, Popup } from 'maplibre-gl';

import { CORAL, NAVY, WHITE } from '../../shared/charts/palette';
import { FullMap, Margins } from '../../shared/map/full-map';
import { FullMapButton } from '../../shared/map/full-map-button';
import { MapButtons } from '../../shared/map/map-buttons';
import {
  firstBase,
  MapStyleChoice,
  MapStyleId,
  overBase,
  styleSwitcher,
} from '../../shared/map/map-styles';
import { loadMapLibre, mapGestures } from '../../shared/map/maplibre';
import {
  TERRAIN_ATTRIBUTION,
  TERRAIN_TILE_PX,
  TERRAIN_TILES,
} from '../../shared/map/terrain-tiles';
import { LayersPanel } from '../layers/layers-panel';
import { MapPlace, MapSegment, PlaceId, segmentsData, segmentsLayer } from '../layers/map-signs';
import { installPlaces } from '../layers/place-markers';
import { AddPoi } from '../poi/add-poi';
import { AddPoiButton } from '../poi/add-poi-button';
import { HomeButton } from '../poi/home-button';
import { installPoiLayer, NAME_OFFSET, POI_ZOOM } from '../poi/poi-layer';
import type { MapPoi } from '../poi/poi.store';
import { SegmentPicker } from '../segments/segment-picker';
import { SegmentPickerButton } from '../segments/segment-picker-button';
import { touchedSign } from '../poi/touched-sign';
import { wayBackData, wayBackLayer } from '../routes/way-back';
import type { TrackRange } from './elevation';

/** A flat map, or the track on the terrain with the camera tilted. */
export type TrackMapMode = '2d' | '3d';

/** The places beside the track, such as weather stations, and the one whose popover is open. */
export interface MapPlaces {
  places: readonly MapPlace[];
  open: PlaceId | null;
  /** What the popover shows: the page keeps it up to date. */
  content: HTMLElement;
  /** A place was pressed, or the map beside them (null). */
  pick: (id: PlaceId | null) => void;
}

/** Choosing the place of a new point of interest. */
export interface NewPlaceOnMap {
  /** The one chosen, marked with a pin. */
  mark: readonly [number, number] | null;
  /** Whether the next touch chooses it; the right button and a long press always do. */
  choosing: boolean;
  choose: (at: readonly [number, number]) => void;
}

/** What the page keeps of a drawn map, and what it can change on it afterwards. */
export interface TrackMapHandle {
  /** Switches between the flat map and the terrain. */
  setMode(mode: TrackMapMode): void;
  /** Changes the map under the track; false when that style cannot be had. */
  setStyle(id: MapStyleId): Promise<boolean>;
  /** Draws a stretch of the track over it, or removes it (null). */
  highlight(range: TrackRange | null): void;
  /** Marks a point of the track, or removes the mark (null). */
  position(index: number | null): void;
  /** Draws the person's segments under the track. */
  segments(segments: readonly MapSegment[]): void;
  /** Draws the places beside the track and the popover of the open one. */
  places(shown: MapPlaces): void;
  /** Draws the points of interest. */
  pois(pois: readonly MapPoi[]): void;
  /** Lets a place be chosen for a new point of interest; until it is called, the map has no such thing. */
  newPlace(shown: NewPlaceOnMap): void;
  /** While it is set, a touch on the track is told as the points of each time it passes there. */
  touchTrack(touched: ((passages: number[]) => void) | null): void;
  /** Moves the map onto a place, near enough to see it well. */
  centre(at: readonly [number, number]): void;
  /** Removes the map and frees what it holds. */
  remove(): void;
}

// Fetched only once the 3D view is asked for.
const TERRAIN_MAX_ZOOM = 15;
/** How far the camera tilts in 3D, in degrees. */
const TERRAIN_PITCH = 60;

/**
 * The map's colours: every route coral, whatever the sport; the stretch chosen
 * on the elevation profile navy on top of it; start white with a navy ring,
 * finish navy with a white ring (the labels tell them apart too).
 */
export const TRACK_COLOURS = {
  route: CORAL,
  stretch: NAVY,
  start: { fill: WHITE, ring: NAVY },
  finish: { fill: NAVY, ring: WHITE },
} as const;
const EMPTY = { type: 'FeatureCollection' as const, features: [] };
/** Around the track, in pixels: more above and at the right, where the buttons are. */
const FIT_PADDING = { top: 52, right: 60, bottom: 16, left: 16 };
/** With places beside it: half of one, which is drawn around its point, and some air. */
const PLACES_PADDING = { top: 64, right: 72, bottom: 28, left: 28 };
/** Between the popover and the edges of the map: beside the buttons, above the credit and a logo. */
const POPOVER_MARGIN = { top: 8, right: 56, bottom: 72, left: 8 };
/** Zoom for a track of one point, which has no extent to fit. */
const POINT_ZOOM = 15;
/** Zoom at least this much on a place that is centred. */
const NEAR_ZOOM = 14;
/** Pixels around the pointer that still touch the track: a hand is not that steady. */
const HIT = 10;
/** The same while a place of the track is asked for: a finger, and nothing else to touch. */
const REACH = 40;
/** Passages this near, in metres, are the same road: a GPS is off by as much. */
const SAME_ROAD_M = 15;

/** Around the pin of a new point of interest, whose tip is at the place: above the credit too. */
const PIN_MARGIN = { top: 56, right: 28, bottom: 32, left: 28 };

const NOTHING: Margins = { top: 0, right: 0, bottom: 0, left: 0 };
/** What is left for the track at least, in pixels: MapLibre does not move to what has no room. */
const ROOM = 60;

/**
 * The room to leave at the edges of a map: what covers it and some air. Less than that where the
 * map is so small, a phone on its side, that nothing would be left.
 */
export function around(
  size: { width: number; height: number },
  air: Margins,
  covered: Margins,
): Margins {
  const fit = (whole: number, before: number, after: number) =>
    Math.min(1, Math.max(0, whole - ROOM) / Math.max(1, before + after));
  const sum = {
    top: air.top + covered.top,
    right: air.right + covered.right,
    bottom: air.bottom + covered.bottom,
    left: air.left + covered.left,
  };
  const [x, y] = [fit(size.width, sum.left, sum.right), fit(size.height, sum.top, sum.bottom)];
  return { top: sum.top * y, right: sum.right * x, bottom: sum.bottom * y, left: sum.left * x };
}

/** Where the camera goes to show the whole track. */
export type TrackView =
  { bounds: [[number, number], [number, number]] } | { center: [number, number] };

/** The track's extent, or its only point when it has none. */
export function trackView(coordinates: readonly [number, number][]): TrackView {
  const lons = coordinates.map(([lon]) => lon);
  const lats = coordinates.map(([, lat]) => lat);
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  if (west === east && south === north) {
    return { center: [west, south] };
  }
  return {
    bounds: [
      [west, south],
      [east, north],
    ],
  };
}

/** Metres in a degree of latitude. */
const DEGREE_M = 111_320;

/**
 * Every time the track passes a place: the nearest point of each passage within `slack` metres of
 * the nearest of all, in the order they were travelled.
 */
export function passagesAt(
  coordinates: readonly [number, number][],
  at: readonly [number, number],
  slack: number,
): number[] {
  // Flat earth: right for the few metres that matter here
  const east = DEGREE_M * Math.cos((at[1] * Math.PI) / 180);
  const distances = coordinates.map(([lon, lat]) =>
    Math.hypot((lon - at[0]) * east, (lat - at[1]) * DEGREE_M),
  );
  const limit = distances.reduce((a, b) => Math.min(a, b), Infinity) + slack;
  // A passage: a run of points within the limit
  const passages: number[] = [];
  distances.forEach((distance, i) => {
    if (distance > limit) {
      return;
    }
    if (i === 0 || distances[i - 1] > limit) {
      passages.push(i);
    } else if (distance < distances[passages[passages.length - 1]]) {
      passages[passages.length - 1] = i;
    }
  });
  return passages;
}

/**
 * The index of the track point nearest to a position. Where the track passes
 * the same place more than once, every passage is as good: it stays on the one
 * nearest to `last`, the point shown before, or takes the first. Otherwise the
 * mark would jump between going and coming back along the same road. Null for an
 * empty track.
 */
export function nearestOnTrack(
  coordinates: readonly [number, number][],
  at: readonly [number, number],
  slack: number,
  last: number | null,
): number | null {
  const passages = passagesAt(coordinates, at, slack);
  if (last === null) {
    return passages[0] ?? null;
  }
  return passages.reduce<number | null>(
    (best, i) => (best === null || Math.abs(i - last) < Math.abs(best - last) ? i : best),
    null,
  );
}

/**
 * Draws a track on a map. Behind a service so the pages can be tested without
 * a real map (jsdom has no layout nor WebGL), and so the map provider can change in one place.
 */
@Injectable({ providedIn: 'root' })
export class TrackMapRenderer {
  /**
   * Draws the track in the element; null when the browser cannot show the map.
   * `onPick` gets the key of a point of interest that was pressed.
   * `onFar` says whether the map is too far for them to be on it.
   * `poisFromFar` keeps them on it all the same.
   * `back` are the stretches where the track goes back over itself, drawn with stripes.
   * `onHover` gets the point of the track under the pointer, null beside it; once per point.
   * `terrain` gives the credit of the altitudes, for a page that asks for them.
   * `covered` says what is over the map at its edges now: the track goes in the rest.
   */
  async render(
    element: HTMLElement,
    coordinates: readonly [number, number][],
    onHover: (index: number | null) => void = () => undefined,
    style: MapStyleId = 'standard',
    onPick: (key: string) => void = () => undefined,
    back: readonly (readonly [number, number][])[] = [],
    onFar: (far: boolean) => void = () => undefined,
    poisFromFar = false,
    covered: () => Margins = () => NOTHING,
    terrain = false,
  ): Promise<TrackMapHandle | null> {
    const [maplibre, first] = await Promise.all([loadMapLibre(), firstBase(style)]);
    let view = trackView(coordinates);
    let air = FIT_PADDING;
    const padding = (of: Margins = air) => {
      const { clientWidth: width, clientHeight: height } = element;
      return around({ width, height }, of, covered());
    };
    /** From the middle of the map to the middle of what is left free. */
    const offset = (): [number, number] => {
      const { top, right, bottom, left } = covered();
      return [(left - right) / 2, (top - bottom) / 2];
    };
    const ends = {
      type: 'FeatureCollection' as const,
      features: [
        { label: 'Partenza', ...TRACK_COLOURS.start, at: coordinates[0] },
        { label: 'Arrivo', ...TRACK_COLOURS.finish, at: coordinates[coordinates.length - 1] },
      ].map(({ label, fill, ring, at }) => ({
        type: 'Feature' as const,
        properties: { label, color: fill, ring },
        geometry: { type: 'Point' as const, coordinates: [...at] },
      })),
    };
    let map: InstanceType<typeof maplibre.Map>;
    try {
      map = new maplibre.Map({
        container: element,
        ...mapGestures(),
        // Never collapsed to an "i" button: the credit stays visible
        attributionControl: {
          compact: false,
          ...(terrain ? { customAttribution: TERRAIN_ATTRIBUTION } : {}),
        },
        ...('bounds' in view
          ? { bounds: view.bounds, fitBoundsOptions: { padding: padding() } }
          : { center: view.center, zoom: POINT_ZOOM }),
        style: overBase(first.base, {
          sources: {
            route: {
              type: 'geojson',
              data: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: coordinates.map((c) => [...c]) },
              },
            },
            back: { type: 'geojson', data: wayBackData(back) },
            segments: { type: 'geojson', data: EMPTY },
            ends: { type: 'geojson', data: ends },
            // Filled by highlight() and position(), as the segments by segments(); empty until then
            stretch: { type: 'geojson', data: EMPTY },
            point: { type: 'geojson', data: EMPTY },
          },
          layers: [
            // Larger than the track: those along it are seen at its sides
            segmentsLayer(7),
            {
              id: 'route',
              type: 'line',
              source: 'route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: { 'line-color': TRACK_COLOURS.route, 'line-width': 4 },
            },
            wayBackLayer(4),
            {
              id: 'stretch',
              type: 'line',
              source: 'stretch',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: { 'line-color': TRACK_COLOURS.stretch, 'line-width': 6, 'line-opacity': 0.9 },
            },
            // Circles rather than markers: no image files to ship
            {
              id: 'ends',
              type: 'circle',
              source: 'ends',
              paint: {
                'circle-radius': 6,
                'circle-color': ['get', 'color'],
                'circle-stroke-color': ['get', 'ring'],
                'circle-stroke-width': 2,
              },
            },
            {
              id: 'point',
              type: 'circle',
              source: 'point',
              paint: {
                'circle-radius': 5,
                'circle-color': WHITE,
                'circle-stroke-color': NAVY,
                'circle-stroke-width': 2,
              },
            },
          ],
        }),
      });
    } catch (error) {
      // No WebGL in this browser: MapLibre cannot create its context
      console.error('The track map cannot be created', error);
      return null;
    }
    // A tooltip on the start and finish circles
    const tooltip = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    map.on('mouseenter', 'ends', (event) => {
      const feature = event.features?.[0];
      if (feature?.geometry.type !== 'Point') {
        return;
      }
      map.getCanvas().style.cursor = 'default';
      tooltip
        .setLngLat(feature.geometry.coordinates as [number, number])
        .setText(String(feature.properties['label']))
        .addTo(map);
    });
    map.on('mouseleave', 'ends', () => tooltip.remove());
    // Zoom buttons and a compass, which also brings a rotated map back to north
    map.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');

    const pois = installPoiLayer(map, {
      before: 'ends',
      name: new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: NAME_OFFSET }),
      pick: onPick,
      far: onFar,
      always: poisFromFar,
    });

    // The name of the segment under the pointer
    const name = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
    const nameSegment = ({ point, lngLat }: MapMouseEvent) => {
      const over = (layer: string) => map.queryRenderedFeatures(point, { layers: [layer] })[0];
      const segment = loaded && !over('ends') && !pois.at(point) ? over('segments') : undefined;
      if (segment) {
        name.setLngLat(lngLat).setText(String(segment.properties['name'])).addTo(map);
      } else {
        name.remove();
      }
    };

    // The place of a new point of interest
    let adding: NewPlaceOnMap | null = null;
    const pin = new maplibre.Marker({ element: touchedSign(), anchor: 'bottom' });
    const choose = ({ lngLat }: MapMouseEvent) => {
      const { lng, lat } = lngLat.wrap();
      adding?.choose([lng, lat]);
    };
    /** Moves the map as little as needed for the pin to be beside what covers it now. */
    const showPin = () => {
      if (!adding?.mark) {
        return;
      }
      // On a phone what comes under the map makes it lower
      map.resize();
      const { clientWidth: width, clientHeight: height } = element;
      const free = around({ width, height }, PIN_MARGIN, covered());
      const { x, y } = map.project([...adding.mark]);
      const over = (at: number, from: number, to: number) => at - Math.min(Math.max(at, from), to);
      const by: [number, number] = [
        over(x, free.left, width - free.right),
        over(y, free.top, height - free.bottom),
      ];
      if (by[0] !== 0 || by[1] !== 0) {
        map.panBy(by);
      }
    };
    const newPlace = (shown: NewPlaceOnMap) => {
      if (!adding) {
        // Not before: a map that listens to it has no menu of the browser.
        // MapLibre fires it for a long press too, and not after the map was turned by dragging.
        map.on('contextmenu', choose);
      }
      adding = shown;
      if (shown.mark) {
        pin.setLngLat([...shown.mark]).addTo(map);
        showPin();
      } else {
        pin.remove();
      }
    };

    // Which point of the track is under the pointer
    let hovered: number | null = null;
    const hover = (index: number | null) => {
      if (index !== hovered) {
        hovered = index;
        onHover(index);
      }
    };
    const onRoute = ({ x, y }: MapMouseEvent['point'], reach: number) =>
      loaded &&
      map.queryRenderedFeatures(
        [
          [x - reach, y - reach],
          [x + reach, y + reach],
        ],
        { layers: ['route'] },
      ).length > 0;
    /** Metres within which two passages are one road; zoomed out, a few pixels are more than that. */
    const roadWidth = ({ point: { x, y }, lngLat }: MapMouseEvent) =>
      Math.max(SAME_ROAD_M, lngLat.distanceTo(map.unproject([x + 1, y])) * 3);
    let touched: ((passages: number[]) => void) | null = null;
    const follow = (event: MapMouseEvent) => {
      if (!onRoute(event.point, HIT)) {
        hover(null);
        return;
      }
      const { lngLat } = event;
      const slack = roadWidth(event);
      hover(nearestOnTrack(coordinates, [lngLat.lng, lngLat.lat], slack, hovered));
    };
    map.on('mousemove', (event) => {
      follow(event);
      nameSegment(event);
    });
    // A finger does not hover: a tap on the track marks the point, one beside it clears it
    map.on('click', (event) => {
      if (adding?.choosing) {
        choose(event);
      } else if (touched) {
        if (onRoute(event.point, REACH)) {
          const { lng, lat } = event.lngLat;
          touched(passagesAt(coordinates, [lng, lat], roadWidth(event)));
        }
      } else if (!pois.press(event.point)) {
        follow(event);
        nameSegment(event);
      }
    });
    map.on('mouseout', () => {
      name.remove();
      hover(null);
    });

    // The stretch and the point: what was asked last, applied once the map has
    // loaded (setData needs the sources); the camera keeps the user's view.
    // A flag rather than isStyleLoaded(), which is false while tiles load.
    type Data = Parameters<GeoJSONSource['setData']>[0];
    let loaded = false;
    let stretch: Data = EMPTY;
    let point: Data = EMPTY;
    let segments: Data = EMPTY;
    const apply = () => {
      if (!loaded) {
        return;
      }
      (map.getSource('stretch') as GeoJSONSource | undefined)?.setData(stretch);
      (map.getSource('point') as GeoJSONSource | undefined)?.setData(point);
      (map.getSource('segments') as GeoJSONSource | undefined)?.setData(segments);
    };

    // 2D or 3D: the last mode asked, applied once the map has loaded
    let mode: TrackMapMode = '2d';
    let shown = first.id;
    /** Only the standard map has no shading of its own. */
    const shade = () => {
      if (map.getLayer('hillshade')) {
        const visibility = mode === '3d' && shown === 'standard' ? 'visible' : 'none';
        map.setLayoutProperty('hillshade', 'visibility', visibility);
      }
    };
    const setStyle = styleSwitcher(map, first.id, (id) => {
      shown = id;
      shade();
      // What was drawn while the style was coming
      apply();
    });
    // The whole track in view, flat or tilted, north up
    const showWholeTrack = (pitch: number) =>
      'bounds' in view
        ? map.fitBounds(view.bounds, { padding: padding(), pitch, bearing: 0 })
        : map.easeTo({
            center: view.center,
            zoom: POINT_ZOOM,
            pitch,
            bearing: 0,
            offset: offset(),
          });
    const applyMode = () => {
      if (!loaded) {
        return;
      }
      if (mode === '3d') {
        if (!map.getSource('terrain')) {
          // Added on the first switch only, so the flat map fetches no elevation
          // tile. Two sources, as MapLibre recommends: terrain and hillshade
          // read the same tiles at different resolutions.
          const dem = {
            type: 'raster-dem' as const,
            tiles: [TERRAIN_TILES],
            tileSize: TERRAIN_TILE_PX,
            encoding: 'terrarium' as const,
            maxzoom: TERRAIN_MAX_ZOOM,
            attribution: TERRAIN_ATTRIBUTION,
          };
          map.addSource('terrain', dem);
          map.addSource('hillshade', dem);
          map.addLayer(
            {
              id: 'hillshade',
              type: 'hillshade',
              source: 'hillshade',
              paint: { 'hillshade-exaggeration': 0.4 },
            },
            // The lowest of what is drawn
            'segments',
          );
        }
        shade();
        map.setTerrain({ source: 'terrain', exaggeration: 1 });
        showWholeTrack(TERRAIN_PITCH);
      } else if (map.getSource('terrain')) {
        map.setTerrain(null);
        shade();
        showWholeTrack(0);
      }
    };

    // The places beside the track
    let moved = false;
    map.on('movestart', (event) => {
      // Moved by hand, not by this code
      moved ||= 'originalEvent' in event && event.originalEvent !== undefined;
    });
    let drawn: readonly MapPlace[] = [];
    let popover: { id: PlaceId; popup: Popup } | null = null;
    let pick: MapPlaces['pick'] = () => undefined;
    map.on('click', () => pick(null));
    map.on('zoom', () => {
      // Its station is not on the map any more
      if (popover && map.getZoom() < POI_ZOOM) {
        pick(null);
      }
    });
    const markers = installPlaces(
      map,
      (element) => new maplibre.Marker({ element }),
      (id) => pick(popover?.id === id ? null : id),
    );

    const drawPlaces = (places: readonly MapPlace[]) => {
      if (!markers.show(places)) {
        // Asked again with the same answer: the map stays as the person left it
        return;
      }
      drawn = places;
      const near = places.filter((place) => place.near).map((place) => place.at);
      const before = JSON.stringify(view);
      const all = trackView([...coordinates, ...near]);
      // From too far they are not on the map: no reason to make the track smaller for them
      const seen =
        near.length > 0 &&
        'bounds' in all &&
        (map.cameraForBounds(all.bounds, { padding: padding(PLACES_PADDING) })?.zoom ?? 0) >=
          POI_ZOOM;
      view = seen ? all : trackView(coordinates);
      air = seen ? PLACES_PADDING : FIT_PADDING;
      // Those farther away do not move it
      if (!moved && JSON.stringify(view) !== before) {
        showWholeTrack(mode === '3d' ? TERRAIN_PITCH : 0);
      }
    };

    /** Moves the map as little as needed for the whole popover to be seen. */
    const showPopover = (popup: Popup) => {
      const box = popup.getElement().getBoundingClientRect();
      const frame = map.getContainer().getBoundingClientRect();
      const over = (before: number, after: number) => (before < 0 ? before : Math.max(0, after));
      const { top, right, bottom, left } = around(
        { width: frame.width, height: frame.height },
        POPOVER_MARGIN,
        covered(),
      );
      const x = over(box.left - frame.left - left, box.right - frame.right + right);
      const y = over(box.top - frame.top - top, box.bottom - frame.bottom + bottom);
      if (x !== 0 || y !== 0) {
        map.panBy([x, y]);
      }
    };

    const drawPopover = (id: PlaceId | null, content: HTMLElement) => {
      const place = drawn.find((p) => p.id === id);
      if (popover?.id === place?.id) {
        return;
      }
      const last = popover;
      popover = null;
      if (last) {
        // What had it can be gone already, with what the popover showed
        const { activeElement } = document;
        const hadFocus = activeElement === document.body || content.contains(activeElement);
        last.popup.remove();
        const button = markers.button(last.id);
        markers.open(null);
        if (hadFocus && !place) {
          button?.focus({ preventScroll: true });
        }
      }
      if (place) {
        const popup = new maplibre.Popup({
          // Over the zoom buttons, when the map is moved under it
          className: 'z-3',
          closeButton: false,
          closeOnClick: false,
          focusAfterOpen: false,
          maxWidth: 'none',
          offset: 18,
        })
          .setLngLat(place.at)
          .setDOMContent(content)
          .addTo(map);
        popover = { id: place.id, popup };
        markers.open(place.id);
        content.focus({ preventScroll: true });
        showPopover(popup);
      }
    };

    map.on('load', () => {
      loaded = true;
      apply();
      applyMode();
    });
    return {
      setStyle,
      highlight: (range) => {
        stretch = range
          ? {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: coordinates.slice(range.from, range.to + 1).map((c) => [...c]),
              },
            }
          : EMPTY;
        apply();
      },
      position: (index) => {
        const at = index === null ? undefined : coordinates[index];
        point = at
          ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [...at] } }
          : EMPTY;
        apply();
      },
      segments: (next) => {
        segments = segmentsData(next);
        apply();
      },
      setMode: (next) => {
        mode = next;
        applyMode();
      },
      places: (shown) => {
        pick = shown.pick;
        drawPlaces(shown.places);
        drawPopover(shown.open, shown.content);
      },
      pois: pois.show,
      newPlace,
      touchTrack: (next) => {
        touched = next;
      },
      centre: (at) => {
        // Asked for by hand: places that come later do not take the map away
        moved = true;
        map.easeTo({ center: [...at], zoom: Math.max(map.getZoom(), NEAR_ZOOM), offset: offset() });
      },
      remove: () => map.remove(),
    };
  }
}

/** The map of one track, with an optional stretch and point drawn over it. */
@Component({
  selector: 'app-track-map',
  imports: [AddPoiButton, FullMapButton, HomeButton, LayersPanel, MapButtons, SegmentPickerButton],
  host: { '(keydown.escape)': 'escape()' },
  template: `<div
    class="relative w-full overflow-hidden"
    [class]="frame ? 'h-full' : 'h-108 rounded-2xl border border-hairline'"
  >
    <!-- With buttons in it, it is not a picture any more -->
    <div
      #map
      class="h-full w-full"
      [class]="
        adding?.choosing() || picker?.step() ? '[&_.maplibregl-canvas]:cursor-crosshair!' : ''
      "
      [attr.role]="places().length > 0 || pois() ? 'region' : 'img'"
      aria-label="Mappa del percorso"
    ></div>
    <!-- The renderer moves the inner one into the popover -->
    <div class="hidden">
      <div
        #popover
        tabindex="-1"
        role="group"
        [attr.aria-label]="placeLabel()"
        class="relative max-h-72 w-60 overflow-y-auto font-sans text-sm text-navy outline-none"
      >
        <ng-content />
        <button
          type="button"
          aria-label="Chiudi"
          class="absolute top-0 right-0 flex h-8 w-8 items-center justify-center rounded-lg hover:bg-pearl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
          (click)="place.set(null)"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
            <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" />
          </svg>
        </button>
      </div>
    </div>
    @if (status() === 'ready') {
      <button
        type="button"
        aria-label="Vista 3D"
        class="absolute top-2 left-2 rounded-full px-3 py-1.5 text-sm font-semibold shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        [class.md:left-90]="frame"
        [class.md:top-3]="frame"
        [class]="mode() === '3d' ? 'bg-navy text-white' : 'bg-white text-navy hover:bg-pearl'"
        [attr.aria-pressed]="mode() === '3d'"
        (click)="toggleMode()"
      >
        3D
      </button>
      <app-map-buttons [compass]="true" [failed]="styleFailed()">
        @if (pois()) {
          <app-layers-panel [far]="far()" />
        }
        <!-- One at a time: also so that they fit beside what is written -->
        @if (adding && !picker?.busy()) {
          <app-add-poi-button />
        }
        @if (picker?.track() && !adding?.busy()) {
          <app-segment-picker-button />
        }
        @if (expandable()) {
          <app-full-map-button />
        }
        <app-home-button (pressed)="goTo($event)" />
      </app-map-buttons>
    }
    @if (status() === 'failed') {
      <p
        class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted"
      >
        Non è stato possibile caricare la mappa.
      </p>
    } @else if (status() === 'unavailable') {
      <p
        class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted"
      >
        Il browser non riesce a mostrare la mappa (WebGL non disponibile).
      </p>
    }
  </div>`,
})
export class TrackMap {
  readonly coordinates = input.required<[number, number][]>();
  /** Where the track goes back over itself, to draw with stripes. */
  readonly back = input<readonly (readonly [number, number][])[]>([]);
  /** A stretch of the track to draw over it, as track indexes. */
  readonly highlight = input<TrackRange | null>(null);
  /** A point of the track to mark, as a track index. */
  readonly position = input<number | null>(null);
  /** The person's segments to draw under the track. */
  readonly segments = input<readonly MapSegment[]>([]);
  /** Places beside the track, such as the weather stations and the webcams. */
  readonly places = input<readonly MapPlace[]>([]);
  /** The place whose popover is open; what it shows is this component's content. */
  readonly place = model<PlaceId | null>(null);
  protected readonly placeLabel = computed(
    () => this.places().find((p) => p.id === this.place())?.label,
  );
  /** The points of interest switched on; null for a map without them. */
  readonly pois = input<readonly MapPoi[] | null>(null);
  /** They are few: on the map from any distance. */
  readonly poisFromFar = input(false);
  /** Has the button that makes it as large as the window, and back: for a page with a FullMapView. */
  readonly expandable = input(false);
  /** A point of interest was pressed. */
  readonly picked = output<MapPoi>();
  /** The point of the track under the pointer, as a track index; null beside it. */
  readonly hover = output<number | null>();
  /** Whether the map is still coming, drawn, impossible in this browser, or failed to load. */
  readonly status = signal<'loading' | 'ready' | 'unavailable' | 'failed'>('loading');
  /** Flat map or terrain; flat at first, so no elevation tile is fetched until asked. */
  readonly mode = signal<TrackMapMode>('2d');
  /** The style chosen could not be loaded: the map is still the one before. */
  protected readonly styleFailed = signal(false);
  /** The map is too far for the points of interest to be on it. */
  protected readonly far = signal(false);

  /** The large map this one is in, whose boxes are over it. */
  protected readonly frame = inject(FullMap, { optional: true });

  /** On a page where a point of interest can be added from the map. */
  protected readonly adding = inject(AddPoi, { optional: true });

  /** On a page where a segment can be created from the track. */
  protected readonly picker = inject(SegmentPicker, { optional: true });

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly popover = viewChild.required<ElementRef<HTMLElement>>('popover');
  private readonly renderer = inject(TrackMapRenderer);
  private readonly style = inject(MapStyleChoice).chosen;

  private handle: TrackMapHandle | null = null;
  private hasPlaces = false;
  private hasSegments = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    let destroyed = false;
    destroyRef.onDestroy(() => {
      destroyed = true;
      this.handle?.remove();
    });
    // After the first render: the map needs its element in the page, with a size
    afterNextRender(async () => {
      let drawn: TrackMapHandle | null;
      try {
        drawn = await this.renderer.render(
          this.element().nativeElement,
          this.coordinates(),
          (index) => this.hover.emit(index),
          this.style(),
          (key) => {
            const poi = this.pois()?.find((p) => p.key === key);
            if (poi) {
              this.picked.emit(poi);
            }
          },
          this.back(),
          (far) => this.far.set(far),
          this.poisFromFar(),
          () => this.frame?.covered() ?? NOTHING,
          this.adding !== null,
        );
      } catch (error) {
        // Offline, or a deploy removed the map's chunk
        console.error('The track map could not be loaded', error);
        if (!destroyed) {
          this.status.set('failed');
        }
        return;
      }
      if (destroyed) {
        // The page was left while the map was loading
        drawn?.remove();
        return;
      }
      this.handle = drawn;
      this.status.set(drawn ? 'ready' : 'unavailable');
      // What was asked while the map was loading
      drawn?.highlight(this.highlight());
      drawn?.position(this.position());
    });
    effect(() => {
      const range = this.highlight();
      this.handle?.highlight(range);
    });
    effect(() => {
      const index = this.position();
      this.handle?.position(index);
    });
    effect(async () => {
      const style = this.style();
      if (this.status() === 'ready' && this.handle) {
        const done = await this.handle.setStyle(style);
        // Of a choice already changed, nothing to say
        if (style === this.style()) {
          this.styleFailed.set(!done);
        }
      }
    });
    effect(() => {
      const pois = this.pois();
      if (this.status() === 'ready' && pois) {
        this.handle?.pois(pois);
      }
    });
    const { adding } = this;
    if (adding) {
      // After the render: the form can cover the place
      afterRenderEffect(() => {
        const [mark, choosing] = [adding.mark(), adding.choosing()];
        adding.form();
        if (this.status() === 'ready') {
          this.handle?.newPlace({
            mark,
            choosing,
            choose: (at) => {
              if (!this.picker?.busy()) {
                adding.touch(at);
              }
            },
          });
        }
      });
    }
    const { picker } = this;
    if (picker) {
      effect(() => {
        const asking = picker.step() !== null;
        if (this.status() === 'ready') {
          this.handle?.touchTrack(asking ? (passages) => picker.touch(passages) : null);
        }
      });
    }
    effect(() => {
      const segments = this.segments();
      if (this.status() === 'ready' && (segments.length > 0 || this.hasSegments)) {
        this.hasSegments = true;
        this.handle?.segments(segments);
      }
    });
    // After the render: the popover is placed by the size of what it shows
    afterRenderEffect(() => {
      const [places, open] = [this.places(), this.place()];
      if (this.status() === 'ready') {
        this.drawPlaces(places, open);
      }
    });
  }

  private drawPlaces(places: readonly MapPlace[], open: PlaceId | null): void {
    if (places.length === 0 && !this.hasPlaces) {
      return;
    }
    this.hasPlaces = true;
    this.handle?.places({
      places,
      open,
      content: this.popover().nativeElement,
      pick: (id) => this.place.set(id),
    });
  }

  /** Moves the map onto a place, and the page onto the map. */
  centre(at: readonly [number, number]): void {
    this.handle?.centre(at);
    // Optional call: jsdom has no scrollIntoView
    this.element().nativeElement.scrollIntoView?.({ block: 'center' });
  }

  /** Moves the map alone, for who is looking at it. */
  protected goTo(at: readonly [number, number]): void {
    this.handle?.centre(at);
  }

  protected escape(): void {
    this.place.set(null);
    if (this.adding?.choosing()) {
      this.adding.close();
    }
    if (this.picker?.step()) {
      this.picker.close();
    }
  }

  /** Flat map to terrain and back. */
  protected toggleMode(): void {
    const mode = this.mode() === '3d' ? '2d' : '3d';
    this.mode.set(mode);
    this.handle?.setMode(mode);
  }
}
