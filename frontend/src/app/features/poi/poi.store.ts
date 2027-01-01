import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';

import { OsmPlace, Poi, PoiChange, PoiIn, PoiKind, PoiService, SharedPoi } from './poi.service';

/** What can be switched on, in the order of the panel. */
export const POI_TOGGLES = [
  { id: 'mine', label: 'I miei POI' },
  { id: 'shared', label: 'Condivisi' },
  { id: 'hut', label: 'Rifugi e bivacchi' },
  { id: 'pass', label: 'Colli' },
  { id: 'peak', label: 'Cime' },
  { id: 'lake', label: 'Laghi' },
] as const;
export type PoiToggle = (typeof POI_TOGGLES)[number]['id'];

export const KIND_NAMES: Record<PoiKind, string> = {
  destination: 'Destinazione',
  home: 'Casa',
  hut: 'Rifugio o bivacco',
  pass: 'Colle',
  peak: 'Cima',
  lake: 'Lago',
  viewpoint: 'Panorama',
};

/** A point of interest as a map shows it, wherever it comes from. */
export interface MapPoi {
  /** Tells it apart on the map. */
  key: string;
  source: 'mine' | 'shared' | 'osm';
  kind: PoiKind;
  name: string;
  at: [number, number];
  altitude: number | null;
  /** Who shares it. */
  owner: string | null;
  note: string | null;
  osmRef: string | null;
}

type Source = MapPoi['source'];
/** `none`: this installation has no copy of the places of OpenStreetMap. */
type SourceState = 'idle' | 'loading' | 'ready' | 'none' | 'failed';

/** Where the browser keeps what is switched on: a page with a choice of its own provides another. */
export const POI_CHOICE = new InjectionToken<string>('POI_CHOICE', {
  factory: () => 'zonedose.poi',
});

/** Whether everything is on until the person chooses: on a page that is about them. */
export const POI_ON_AT_FIRST = new InjectionToken<boolean>('POI_ON_AT_FIRST', {
  factory: () => false,
});

const sourceOf = (toggle: PoiToggle): Source =>
  toggle === 'mine' || toggle === 'shared' ? toggle : 'osm';

export const fromMine = (p: Poi): MapPoi => ({
  key: `mine:${p.id}`,
  source: 'mine',
  kind: p.kind,
  name: p.name,
  at: [p.lon, p.lat],
  altitude: p.altitude_m,
  owner: null,
  note: p.note,
  osmRef: p.osm_ref,
});

const fromShared = (p: SharedPoi): MapPoi => ({
  key: `shared:${p.id}`,
  source: 'shared',
  kind: p.kind,
  name: p.name,
  at: [p.lon, p.lat],
  altitude: p.altitude_m,
  owner: p.owner,
  note: null,
  osmRef: null,
});

const fromOsm = ([ref, kind, name, lon, lat, altitude]: OsmPlace): MapPoi => ({
  key: `osm:${ref}`,
  source: 'osm',
  kind,
  name,
  at: [lon, lat],
  altitude,
  owner: null,
  note: null,
  osmRef: ref,
});

/**
 * The points of interest of a page's maps, which provides it: what is switched on, and what there
 * is to show. Nothing is asked for until something is switched on. The places of OpenStreetMap
 * come all together, so that no request says where a person is looking.
 */
@Injectable()
export class PoiStore {
  private readonly api = inject(PoiService);
  private readonly key = inject(POI_CHOICE);

  readonly shown = signal<ReadonlySet<PoiToggle>>(read(this.key, inject(POI_ON_AT_FIRST)));
  readonly allShown = computed(() => this.shown().size === POI_TOGGLES.length);

  private readonly mine = signal<readonly Poi[]>([]);
  private readonly shared = signal<readonly MapPoi[]>([]);
  private readonly osm = signal<readonly MapPoi[]>([]);
  private readonly states = signal<Record<Source, SourceState>>({
    mine: 'idle',
    shared: 'idle',
    osm: 'idle',
  });

  private readonly wanted = computed(() => new Set([...this.shown()].map(sourceOf)));
  private readonly any = (state: SourceState) =>
    [...this.wanted()].some((source) => this.states()[source] === state);
  /** One's own as they are saved, the latest first, and how far their list is. */
  readonly own = this.mine.asReadonly();
  readonly ownState = computed(() => this.states().mine);
  /** Where the person lives: of more than one, the latest made. */
  readonly home = computed(() => this.mine().find((p) => p.kind === 'home') ?? null);
  readonly loading = computed(() => this.any('loading'));
  readonly failed = computed(() => this.any('failed'));
  /** Asked for the places of OpenStreetMap where there are none. */
  readonly noPlaces = computed(() => this.any('none'));

  readonly visible = computed<readonly MapPoi[]>(() => {
    const shown = this.shown();
    const mine = shown.has('mine') ? this.mine().map(fromMine) : [];
    // Saved from OpenStreetMap: one sign, one's own
    const own = new Set(mine.map((p) => p.osmRef));
    return [
      ...this.osm().filter((p) => shown.has(p.kind as PoiToggle) && !own.has(p.osmRef)),
      ...(shown.has('shared') ? this.shared() : []),
      ...mine,
    ];
  });

  constructor() {
    this.load();
  }

  toggle(toggle: PoiToggle): void {
    const shown = new Set(this.shown());
    if (!shown.delete(toggle)) {
      shown.add(toggle);
    }
    this.show(shown);
  }

  /** Everything on, or off when it all is. */
  toggleAll(): void {
    this.show(new Set(this.allShown() ? [] : POI_TOGGLES.map((t) => t.id)));
  }

  private show(shown: ReadonlySet<PoiToggle>): void {
    this.shown.set(shown);
    write(this.key, shown);
    this.load();
  }

  /** Asks again for what did not come. */
  retry(): void {
    this.load();
  }

  /** Whether the person has it already: their own, or saved from another. */
  isMine(poi: MapPoi): boolean {
    return (
      poi.source === 'mine' ||
      this.mine().some((m) =>
        poi.osmRef
          ? m.osm_ref === poi.osmRef
          : m.name === poi.name && m.lon === poi.at[0] && m.lat === poi.at[1],
      )
    );
  }

  /** Saves a place among the person's own; it fails as the request does. */
  async save(place: PoiIn): Promise<void> {
    const saved = await this.api.add(place);
    this.mine.update((mine) => [saved, ...mine.filter((p) => p.id !== saved.id)]);
  }

  /** Changes one of the person's own; when it fails, it stays as it was. */
  async change(id: number, change: PoiChange): Promise<void> {
    const changed = await this.api.change(id, change);
    this.mine.update((mine) => mine.map((p) => (p.id === id ? changed : p)));
  }

  async remove(id: number): Promise<void> {
    try {
      await this.api.delete(id);
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 404)) {
        throw error;
      }
      // Gone already, from another page
    }
    this.mine.update((mine) => mine.filter((p) => p.id !== id));
  }

  /** The person's own behind a sign of the map, as it is now; null for those of others. */
  ownOf(poi: MapPoi): Poi | null {
    return this.mine().find((p) => poi.key === fromMine(p).key) ?? null;
  }

  /** Asks for the list of one's own, whatever is on the map. */
  loadOwn(): void {
    void this.ask('mine', async () => {
      const list = await this.api.mine();
      // One can have been saved in the meantime
      this.mine.update((now) => [...now.filter((p) => !list.some((q) => q.id === p.id)), ...list]);
    });
  }

  private load(): void {
    const wanted = this.wanted();
    if (wanted.size === 0) {
      return;
    }
    // One's own always: they say which of the others are saved already
    this.loadOwn();
    if (wanted.has('shared')) {
      void this.ask('shared', async () =>
        this.shared.set((await this.api.shared()).map(fromShared)),
      );
    }
    if (wanted.has('osm')) {
      void this.ask('osm', async () => {
        const places = await this.api.places();
        this.osm.set((places ?? []).map(fromOsm));
        return places ? 'ready' : 'none';
      });
    }
  }

  /** Once, unless it failed or there was nothing. */
  private async ask(source: Source, work: () => Promise<SourceState | void>): Promise<void> {
    const state = this.states()[source];
    if (state === 'loading' || state === 'ready') {
      return;
    }
    const set = (next: SourceState) => this.states.update((s) => ({ ...s, [source]: next }));
    set('loading');
    try {
      set((await work()) ?? 'ready');
    } catch (error) {
      console.error('The points of interest could not be loaded', error);
      set('failed');
    }
  }
}

// localStorage can be unavailable (private mode, blocked storage): the choice then lasts as
// long as the page.
function read(key: string, onAtFirst: boolean): ReadonlySet<PoiToggle> {
  const all = POI_TOGGLES.map((t) => t.id);
  const first = new Set(onAtFirst ? all : []);
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
    return Array.isArray(kept) ? new Set(all.filter((id) => kept.includes(id))) : first;
  } catch {
    return first;
  }
}

function write(key: string, shown: ReadonlySet<PoiToggle>): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify([...shown]));
  } catch {
    // see read
  }
}
