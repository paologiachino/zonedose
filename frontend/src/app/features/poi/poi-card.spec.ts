import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { fakeAttachments } from '../../../testing/attachments';
import { poi, sharedPoi } from '../../../testing/poi';
import { settle } from '../../../testing/settle';
import type { Attachments } from '../attachments/attachments.service';
import { PoiCard } from './poi-card';
import { Poi, PoiIn, PoiService } from './poi.service';
import { MapPoi, PoiStore } from './poi.store';

const HUT: MapPoi = {
  key: 'osm:node/1',
  source: 'osm',
  kind: 'hut',
  name: 'Synthetic hut',
  at: [7.3, 45.7],
  altitude: 2580,
  owner: null,
  note: null,
  osmRef: 'node/1',
};

describe('PoiCard', () => {
  let fixture: ComponentFixture<PoiCard>;
  let add: (place: PoiIn) => Promise<unknown>;
  let asked: PoiIn[];
  let mine: Poi[];

  /** The photos and posts of any of them. */
  let attached: () => Attachments;

  beforeEach(() => {
    attached = () => ({ photos: [], posts: [] });
    localStorage.clear();
    mine = [];
    asked = [];
    add = async (place) => ({ ...place, id: 9, shared: false });
    TestBed.configureTestingModule({
      providers: [
        fakeAttachments(async () => attached()),
        PoiStore,
        {
          provide: PoiService,
          useValue: {
            mine: async () => mine,
            add: (place: PoiIn) => (asked.push(place), add(place)),
          },
        },
      ],
    });
  });

  const text = () =>
    (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
  const button = (label: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === label,
    );
  const open = async (poi: MapPoi, passing: 'no' | 'yes' | 'full' = 'no') => {
    fixture = TestBed.createComponent(PoiCard);
    fixture.componentRef.setInput('poi', poi);
    fixture.componentRef.setInput('passing', passing);
    await settle(fixture);
  };

  it('says what it is and where it comes from', async () => {
    await open(HUT);
    expect(text()).toContain('Synthetic hut');
    expect(text()).toContain('Rifugio o bivacco · 2580 m · © OpenStreetMap');
    expect(button('Passa di qui')).toBeUndefined();
    const { owner } = sharedPoi();
    await open({ ...HUT, source: 'shared', osmRef: null, altitude: null, owner });
    expect(text()).toContain('Rifugio o bivacco · di Synthetic Friend');
    await open({ ...HUT, source: 'mine', note: 'Bring water' }, 'yes');
    expect(text()).toContain('Bring water');
    expect(button('Salva tra i miei')).toBeUndefined();
    expect(button('Passa di qui')!.disabled).toBe(false);
  });

  it('saves a copy, once', async () => {
    await open(HUT, 'full');
    expect(button('Passa di qui')!.disabled).toBe(true);
    button('Salva tra i miei')!.click();
    await settle(fixture);
    expect(asked).toEqual([
      {
        name: 'Synthetic hut',
        kind: 'hut',
        note: null,
        lon: 7.3,
        lat: 45.7,
        altitude_m: 2580,
        osm_ref: 'node/1',
      },
    ]);
    expect(text()).toContain('Salvato');
    expect(button('Salva tra i miei')).toBeUndefined();
  });

  it('says when it is not saved, and not of the next one', async () => {
    add = () => Promise.reject(new HttpErrorResponse({ status: 422 }));
    await open(HUT);
    button('Salva tra i miei')!.click();
    await settle(fixture);
    expect(text()).toContain('forse hai già 1.000 POI');
    expect(button('Salva tra i miei')!.disabled).toBe(false);
    fixture.componentRef.setInput('poi', { ...HUT, key: 'osm:node/2', osmRef: 'node/2' });
    await settle(fixture);
    expect(text()).not.toContain('Non è stato salvato');
  });

  describe('photos and posts', () => {
    const MINE: MapPoi = { ...HUT, key: 'mine:1', source: 'mine', osmRef: null };
    const el = () => fixture.nativeElement as HTMLElement;

    beforeEach(async () => {
      mine = [poi(), poi({ id: 2, name: 'Second' })];
      TestBed.inject(PoiStore).loadOwn();
      attached = () => ({ photos: [{ id: 7, caption: null }], posts: [] });
    });

    it('are on the card of one’s own, to add to', async () => {
      await open(MINE);
      expect(text()).toContain('Foto e post (1)');
      expect(el().querySelectorAll('app-photos-and-posts img')).toHaveLength(1);
      expect(button('Aggiungi foto')).toBeTruthy();
    });

    it('are not on those of others or of the map', async () => {
      await open(HUT);
      expect(text()).not.toContain('Foto e post');
      await open({ ...HUT, source: 'shared', key: 'shared:50', osmRef: null });
      expect(text()).not.toContain('Foto e post');
    });

    it('are only to look at over a large map, and not there when there are none', async () => {
      await open(MINE);
      fixture.componentRef.setInput('lookOnly', true);
      await settle(fixture);
      expect(el().querySelectorAll('app-photos-and-posts img')).toHaveLength(1);
      expect(button('Aggiungi foto')).toBeUndefined();
      attached = () => ({ photos: [], posts: [] });
      fixture.componentRef.setInput('poi', { ...MINE, key: 'mine:2' });
      await settle(fixture);
      expect(text()).toContain('Second');
      expect(text()).not.toContain('Foto e post');
    });

    it('can be added while changing it, over a large map too', async () => {
      await open(MINE);
      fixture.componentRef.setInput('lookOnly', true);
      await settle(fixture);
      button('Modifica')!.click();
      await settle(fixture);
      expect(el().querySelector('app-poi-form')).not.toBeNull();
      expect(el().querySelectorAll('app-photos-and-posts img')).toHaveLength(1);
      expect(button('Aggiungi foto')).toBeTruthy();
    });

    it('leave nothing half written on the next one', async () => {
      await open(MINE);
      button('Aggiungi post')!.click();
      await settle(fixture);
      expect(el().querySelector('app-post-form')).not.toBeNull();
      fixture.componentRef.setInput('poi', { ...MINE, key: 'mine:2' });
      await settle(fixture);
      expect(el().querySelector('app-post-form')).toBeNull();
      expect(button('Aggiungi post')).toBeTruthy();
    });
  });
});
