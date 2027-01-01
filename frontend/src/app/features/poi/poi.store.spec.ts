import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { poi, sharedPoi } from '../../../testing/poi';
import { OsmPlace, PoiChange, PoiIn, PoiService } from './poi.service';
import { POI_CHOICE, POI_ON_AT_FIRST, PoiStore } from './poi.store';

const HUT: OsmPlace = ['node/1', 'hut', 'Synthetic hut', 7.3, 45.7, 2580];
const PEAK: OsmPlace = ['node/2', 'peak', 'Synthetic peak', 7.4, 45.8, null];

describe('PoiStore', () => {
  const api = {
    mine: vi.fn(async () => [poi()]),
    shared: vi.fn(async () => [sharedPoi()]),
    places: vi.fn(async (): Promise<OsmPlace[] | null> => [HUT, PEAK]),
    change: vi.fn(async (id: number, change: PoiChange) => poi({ id, ...change })),
    delete: vi.fn<PoiService['delete']>(async () => undefined),
    add: vi.fn(async (place: PoiIn) => ({ ...place, id: 9, shared: false })),
  };
  const done = () => new Promise((r) => setTimeout(r));
  const names = (store: PoiStore) => store.visible().map((p) => p.name);

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [PoiStore, { provide: PoiService, useValue: api }],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('asks for nothing until something is switched on', async () => {
    const store = TestBed.inject(PoiStore);
    await done();
    expect(store.visible()).toEqual([]);
    expect(api.mine).not.toHaveBeenCalled();
    expect(api.shared).not.toHaveBeenCalled();
    expect(api.places).not.toHaveBeenCalled();
  });

  it('asks once for each source, and shows only what is on', async () => {
    const store = TestBed.inject(PoiStore);
    store.toggle('hut');
    store.toggle('peak');
    await done();
    expect(names(store)).toEqual(['Synthetic hut', 'Synthetic peak']);
    store.toggle('hut');
    store.toggle('hut');
    store.toggle('peak');
    await done();
    expect(names(store)).toEqual(['Synthetic hut']);
    expect(api.places).toHaveBeenCalledOnce();
    expect(api.shared).not.toHaveBeenCalled();
    store.toggle('shared');
    store.toggle('mine');
    await done();
    expect(names(store)).toEqual([
      'Synthetic hut',
      'Synthetic viewpoint',
      'Synthetic picnic place',
    ]);
    expect(api.mine).toHaveBeenCalledOnce();
  });

  it('keeps the choice in the browser, and only what it knows', async () => {
    TestBed.inject(PoiStore).toggle('shared');
    expect(localStorage.getItem('zonedose.poi')).toBe('["shared"]');
    localStorage.setItem('zonedose.poi', '["peak","elsewhere"]');
    const again = TestBed.runInInjectionContext(() => new PoiStore());
    expect([...again.shown()]).toEqual(['peak']);
    await done();
    expect(names(again)).toEqual(['Synthetic peak']);
    for (const broken of ['{', '7', 'null']) {
      localStorage.setItem('zonedose.poi', broken);
      expect(TestBed.runInInjectionContext(() => new PoiStore()).shown().size).toBe(0);
    }
  });

  it('can have everything on at first, and nothing when the person chose so', () => {
    TestBed.overrideProvider(POI_CHOICE, { useValue: 'synthetic' });
    TestBed.overrideProvider(POI_ON_AT_FIRST, { useValue: true });
    const store = TestBed.inject(PoiStore);
    expect(store.allShown()).toBe(true);
    store.toggleAll();
    expect(store.shown().size).toBe(0);
    expect(localStorage.getItem('synthetic')).toBe('[]');
    const again = TestBed.runInInjectionContext(() => new PoiStore());
    expect(again.shown().size).toBe(0);
  });

  it('works where nothing can be kept', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const store = TestBed.inject(PoiStore);
    store.toggle('mine');
    expect(store.shown().has('mine')).toBe(true);
  });

  it('shows once a place of OpenStreetMap that was saved, as one’s own', async () => {
    api.mine.mockResolvedValueOnce([poi({ name: 'My hut', kind: 'hut', osm_ref: 'node/1' })]);
    const store = TestBed.inject(PoiStore);
    store.toggle('hut');
    await done();
    // One's own are off: the sign stays, and is known to be saved
    expect(names(store)).toEqual(['Synthetic hut']);
    expect(store.isMine(store.visible()[0])).toBe(true);
    store.toggle('mine');
    expect(names(store)).toEqual(['My hut']);
  });

  it('says what does not answer, keeps the rest, and asks again', async () => {
    api.places.mockRejectedValueOnce(new Error('down'));
    const store = TestBed.inject(PoiStore);
    store.toggle('mine');
    store.toggle('hut');
    expect(store.loading()).toBe(true);
    await done();
    expect([store.loading(), store.failed()]).toEqual([false, true]);
    expect(names(store)).toEqual(['Synthetic picnic place']);
    store.retry();
    await done();
    expect(store.failed()).toBe(false);
    expect(names(store)).toEqual(['Synthetic hut', 'Synthetic picnic place']);
    expect(api.mine).toHaveBeenCalledOnce();
  });

  it('says where there are no places of OpenStreetMap', async () => {
    api.places.mockResolvedValueOnce(null);
    const store = TestBed.inject(PoiStore);
    store.toggle('lake');
    await done();
    expect([store.noPlaces(), store.failed()]).toEqual([true, false]);
    store.toggle('lake');
    expect(store.noPlaces()).toBe(false);
  });

  it('has what was saved at once, also while the list is coming', async () => {
    const store = TestBed.inject(PoiStore);
    store.toggle('mine');
    await store.save({ ...poi(), name: 'Just saved' });
    await done();
    expect(names(store).sort()).toEqual(['Just saved', 'Synthetic picnic place']);
  });

  it('has the list of one’s own without anything on the map', async () => {
    const store = TestBed.inject(PoiStore);
    expect(store.ownState()).toBe('idle');
    store.loadOwn();
    await done();
    expect([store.ownState(), store.own().length]).toEqual(['ready', 1]);
    expect(store.visible()).toEqual([]);
  });

  it('changes and deletes, and keeps what could not be', async () => {
    const store = TestBed.inject(PoiStore);
    store.toggle('mine');
    await done();
    const change = { name: 'Renamed', kind: 'lake', note: null, shared: true } as const;
    await store.change(1, change);
    expect(names(store)).toEqual(['Renamed']);
    expect(store.ownOf(store.visible()[0])?.shared).toBe(true);

    const down = new HttpErrorResponse({ status: 503 });
    api.change.mockRejectedValueOnce(down);
    await expect(store.change(1, { ...change, name: 'Lost' })).rejects.toBe(down);
    api.delete.mockRejectedValueOnce(down);
    await expect(store.remove(1)).rejects.toBe(down);
    expect(names(store)).toEqual(['Renamed']);

    // Deleted already elsewhere: it is gone all the same
    api.delete.mockRejectedValueOnce(new HttpErrorResponse({ status: 404 }));
    await store.remove(1);
    expect(store.own()).toEqual([]);
  });

  it('knows the copy of one shared by another', async () => {
    const store = TestBed.inject(PoiStore);
    store.toggle('shared');
    await done();
    const [other] = store.visible();
    expect(store.isMine(other)).toBe(false);
    const { name, kind, altitude: altitude_m } = other;
    await store.save({
      ...{ name, kind, altitude_m, note: null, osm_ref: null },
      lon: other.at[0],
      lat: other.at[1],
    });
    expect(store.isMine(other)).toBe(true);
  });
});
