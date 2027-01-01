import {
  computed,
  effect,
  inject,
  Injectable,
  InjectionToken,
  signal,
  untracked,
} from '@angular/core';

import { ConditionsStore } from '../routes/conditions.store';
import type { LinePlace } from '../routes/routes.service';
import type { ListedSegment, SegmentSport } from '../segments/segments.service';
import { SegmentsService } from '../segments/segments.service';
import type { Webcam } from '../webcams/webcams.service';
import { WebcamsStore } from '../webcams/webcams.store';
import type { MapPlace, MapSegment, PlaceId } from './map-signs';

/** What a map can show besides the points of interest, in the order of its menu. */
export const LAYERS = [
  { id: 'segments', label: 'I miei segmenti' },
  { id: 'weather', label: 'Dati meteo' },
  { id: 'webcams', label: 'Webcam' },
] as const;
export type Layer = (typeof LAYERS)[number]['id'];

/** Of one page: where the browser keeps what is on, and what is on until the person chooses. */
export interface LayersChoice {
  key: string;
  on: readonly Layer[];
}
export const LAYERS_CHOICE = new InjectionToken<LayersChoice>('LAYERS_CHOICE');

/** The start of a line, its highest point and its finish: what the weather is asked of. */
export function linePlaces(line: {
  coordinates: readonly (readonly [number, number])[];
  altitude_m: readonly (number | null)[];
  distance_m: readonly number[];
}): LinePlace[] | null {
  const last = line.coordinates.length - 1;
  if (last < 1) {
    return null;
  }
  let top = 0;
  line.altitude_m.forEach((altitude, i) => {
    if (altitude !== null && altitude > (line.altitude_m[top] ?? -Infinity)) {
      top = i;
    }
  });
  return [...new Set([0, top, last])].map((i) => ({
    lon: line.coordinates[i][0],
    lat: line.coordinates[i][1],
    altitude_m: line.altitude_m[i],
    from_start_m: line.distance_m[i],
  }));
}

/**
 * The person's segments, the weather stations and the webcams on the map of a page, which provides it with a
 * LAYERS_CHOICE; with a ConditionsStore too where there is the weather. What is off is not asked for.
 */
@Injectable()
export class MapLayers {
  private readonly api = inject(SegmentsService);
  private readonly conditions = inject(ConditionsStore, { optional: true });
  private readonly cameras = inject(WebcamsStore);
  private readonly choice = inject(LAYERS_CHOICE);

  /** Whose segments there are; null for a sport without them. */
  readonly sport = signal<SegmentSport | null>(null);
  /** The segment the page is about: it is on the map already. */
  readonly except = signal<number | null>(null);

  private readonly on = signal<ReadonlySet<Layer>>(read(this.choice));
  /** What the menu has, with what is on. */
  readonly offered = computed(() =>
    LAYERS.filter(
      ({ id }) =>
        id === 'webcams' || (id === 'segments' ? this.sport() !== null : this.conditions !== null),
    ).map((layer) => ({ ...layer, on: this.on().has(layer.id) })),
  );
  private readonly shows = (layer: Layer) =>
    this.offered().some(({ id, on }) => id === layer && on);

  /** The segments of every sport, once loaded. */
  readonly all = signal<readonly ListedSegment[]>([]);
  private readonly loading = signal<'idle' | 'loading' | 'ready' | 'failed'>('idle');

  readonly segments = computed<readonly MapSegment[]>(() =>
    this.shows('segments')
      ? this.all().filter((s) => s.sport === this.sport() && s.id !== this.except())
      : [],
  );

  /** The stations that speak of the line of the page. */
  private readonly near = computed(
    () => new Set(this.conditions?.stations().map((station) => station.id)),
  );
  /** The one that does not say where it is, is not there. */
  readonly stations = computed<readonly MapPlace[]>(() =>
    this.shows('weather')
      ? (this.conditions?.onMap() ?? []).flatMap(({ id, name, at }) =>
          at
            ? [
                {
                  kind: 'station',
                  id,
                  label: `Stazione meteo: ${name}`,
                  at,
                  near: this.near().has(id),
                },
              ]
            : [],
        )
      : [],
  );

  readonly webcams = computed<readonly MapPlace[]>(() =>
    this.shows('webcams')
      ? this.cameras.webcams().map(({ id, name, longitude, latitude }) => ({
          kind: 'webcam',
          id,
          label: `Webcam: ${name}`,
          at: [longitude, latitude],
          near: false,
        }))
      : [],
  );
  /** What a map has as buttons. */
  readonly places = computed(() => [...this.stations(), ...this.webcams()]);

  /** Why something that is on is not on the map. */
  readonly notes = computed<readonly { layer: Layer; text: string; retry: boolean }[]>(() => {
    const notes: { layer: Layer; text: string; retry: boolean }[] = [];
    const say = (layer: Layer, text: string | null, retry = false) => {
      if (text) {
        notes.push({ layer, text, retry });
      }
    };
    if (this.shows('segments')) {
      const state = this.loading();
      say(
        'segments',
        state === 'failed'
          ? 'I segmenti non sono arrivati.'
          : state === 'loading'
            ? 'Carico i segmenti…'
            : state === 'ready' && this.segments().length === 0
              ? 'Non hai segmenti di questo sport da mostrare.'
              : null,
        state === 'failed',
      );
    }
    if (this.shows('weather')) {
      const state = this.conditions?.mapState();
      const some = this.stations().length > 0;
      say(
        'weather',
        state === 'failed'
          ? some
            ? 'Le altre stazioni meteo non sono arrivate.'
            : 'Il meteo non risponde.'
          : some
            ? null
            : state === 'none'
              ? 'Il meteo non è disponibile.'
              : state === 'ready'
                ? 'Nessuna stazione meteo ha dati recenti.'
                : 'Carico il meteo…',
        state === 'failed',
      );
    }
    if (this.shows('webcams')) {
      const state = this.cameras.state();
      say(
        'webcams',
        state === 'failed'
          ? 'Le webcam non sono arrivate.'
          : state === 'none' || (state === 'ready' && this.webcams().length === 0)
            ? 'Le webcam non sono disponibili.'
            : state === 'ready'
              ? null
              : 'Carico le webcam…',
        state === 'failed',
      );
    }
    return notes;
  });

  constructor() {
    effect(() => {
      if (this.shows('segments')) {
        untracked(() => void this.load());
      }
    });
    effect(() => {
      const on = this.shows('weather');
      untracked(() => this.conditions?.showOnMap(on));
    });
    effect(() => {
      if (this.shows('webcams')) {
        untracked(() => void this.cameras.load());
      }
    });
  }

  /** The webcam behind a place of the map, while it is there; null for a station. */
  webcam(id: PlaceId | null): Webcam | null {
    return this.webcams().some((place) => place.id === id)
      ? (this.cameras.webcams().find((webcam) => webcam.id === id) ?? null)
      : null;
  }

  toggle(layer: Layer): void {
    const on = new Set(this.on());
    if (!on.delete(layer)) {
      on.add(layer);
    }
    this.on.set(on);
    write(this.choice.key, on);
  }

  /** Asks again for what did not come. */
  retry(layer: Layer): void {
    if (layer === 'segments') {
      void this.load();
    } else if (layer === 'webcams') {
      void this.cameras.load();
    } else {
      void this.conditions?.retry();
    }
  }

  /**
   * Has the stations near a line say how far they are from it, only while the weather is on.
   * To call in a constructor.
   */
  follow(line: () => readonly LinePlace[] | null): void {
    // A point moved in the middle changes nothing
    const places = computed(line, { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
    effect(() => {
      const next = places();
      const on = this.shows('weather');
      untracked(() => {
        if (on && next) {
          this.conditions?.near(next);
        } else {
          this.conditions?.clear();
        }
      });
    });
  }

  /** The segments, once: also for a page that wants them while they are off. */
  async load(): Promise<void> {
    if (this.loading() === 'loading' || this.loading() === 'ready') {
      return;
    }
    this.loading.set('loading');
    try {
      this.all.set(await this.api.list());
      this.loading.set('ready');
    } catch (error) {
      console.error('The segments could not be loaded', error);
      this.loading.set('failed');
    }
  }
}

/** What there was when the browser kept only the list of what is on. */
const FIRST_LAYERS: readonly Layer[] = ['segments', 'weather'];

// What is off is kept too: a layer that is new to the person starts as the page wants.
// localStorage can be unavailable (private mode, blocked storage): the choice then lasts as
// long as the page.
function read({ key, on }: LayersChoice): ReadonlySet<Layer> {
  const ids = LAYERS.map((l) => l.id);
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
    const chosen = (id: Layer): unknown =>
      Array.isArray(kept)
        ? FIRST_LAYERS.includes(id)
          ? kept.includes(id)
          : undefined
        : (kept as Partial<Record<Layer, unknown>> | null)?.[id];
    return new Set(
      ids.filter((id) => {
        const choice = chosen(id);
        return typeof choice === 'boolean' ? choice : on.includes(id);
      }),
    );
  } catch {
    return new Set(on);
  }
}

function write(key: string, on: ReadonlySet<Layer>): void {
  try {
    globalThis.localStorage?.setItem(
      key,
      JSON.stringify(Object.fromEntries(LAYERS.map(({ id }) => [id, on.has(id)]))),
    );
  } catch {
    // see read
  }
}
