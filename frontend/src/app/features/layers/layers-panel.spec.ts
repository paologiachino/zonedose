import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../testing/settle';
import { OpenMapPanel } from '../../shared/map/open-map-panel';
import { LayersPanel } from './layers-panel';
import { MapLayers } from './map-layers';
import { PoiService } from '../poi/poi.service';
import { PoiStore } from '../poi/poi.store';

describe('LayersPanel', () => {
  let fixture: ComponentFixture<LayersPanel>;
  const places = vi.fn();

  beforeEach(async () => {
    localStorage.clear();
    places.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        PoiStore,
        OpenMapPanel,
        { provide: PoiService, useValue: { mine: async () => [], shared: async () => [], places } },
      ],
    });
    fixture = TestBed.createComponent(LayersPanel);
    await settle(fixture);
  });
  afterEach(() => vi.restoreAllMocks());

  const el = () => fixture.nativeElement as HTMLElement;
  const button = () =>
    el().querySelector<HTMLButtonElement>('[aria-label="Cosa mostra la mappa"]')!;
  const tick = async (index: number) => {
    el().querySelectorAll<HTMLInputElement>('input')[index].click();
    await settle(fixture);
  };

  it('opens with nothing on, and closes with Esc', async () => {
    expect(button().getAttribute('aria-expanded')).toBe('false');
    button().click();
    await settle(fixture);
    const boxes = [...el().querySelectorAll('input')];
    expect(boxes.map((b) => b.checked)).toEqual(Array(7).fill(false));
    expect(boxes.every((b) => b.getAttribute('role') === 'switch')).toBe(true);
    expect([...el().querySelectorAll('label')].map((l) => l.textContent!.trim())).toEqual([
      'Tutti i POI',
      'I miei POI',
      'Condivisi',
      'Rifugi e bivacchi',
      'Colli',
      'Cime',
      'Laghi',
    ]);
    // Each with the sign it has on the map
    expect(el().querySelectorAll('label app-poi-icon svg')).toHaveLength(6);
    boxes[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(fixture);
    expect(el().querySelector('input')).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('has one switch for all of them, on only when they all are', async () => {
    places.mockResolvedValue([]);
    button().click();
    await settle(fixture);
    const checked = () => [...el().querySelectorAll('input')].map((b) => b.checked);
    await tick(0);
    expect(checked()).toEqual(Array(7).fill(true));
    await tick(2);
    expect(checked()).toEqual([false, true, false, true, true, true, true]);
    // The missing one, not all of them off
    await tick(0);
    expect(checked()).toEqual(Array(7).fill(true));
    await tick(0);
    expect(checked()).toEqual(Array(7).fill(false));
  });

  it('says to come nearer, only with something to see', async () => {
    fixture.componentRef.setInput('far', true);
    await settle(fixture);
    button().click();
    await settle(fixture);
    expect(el().textContent).not.toContain('Avvicinati');
    await tick(1);
    expect(el().querySelector('#layers-panel')!.textContent).toContain(
      'Avvicinati per vedere i POI',
    );
    // Only in the menu: nothing over the map
    button().click();
    await settle(fixture);
    expect(el().textContent).not.toContain('Avvicinati');
    button().click();
    fixture.componentRef.setInput('far', false);
    await settle(fixture);
    expect(el().textContent).not.toContain('Avvicinati');
  });

  it('says what did not come, and asks again', async () => {
    places.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(null);
    button().click();
    await settle(fixture);
    await tick(3);
    expect(el().textContent).toContain('Non tutto è arrivato');
    [...el().querySelectorAll('button')].find((b) => b.textContent === 'Riprova')!.click();
    await settle(fixture);
    expect(el().textContent).not.toContain('Non tutto è arrivato');
    expect(el().textContent).toContain('non sono ancora disponibili');
  });

  it('says that the weather stations and the webcams too need a nearer map', async () => {
    const offered = signal([{ id: 'weather', label: 'Dati meteo', on: true }]);
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        PoiStore,
        OpenMapPanel,
        { provide: PoiService, useValue: { mine: async () => [], shared: async () => [], places } },
        { provide: MapLayers, useValue: { offered, notes: () => [] } },
      ],
    });
    fixture = TestBed.createComponent(LayersPanel);
    fixture.componentRef.setInput('far', true);
    await settle(fixture);
    button().click();
    await settle(fixture);
    expect(el().textContent).toContain('Avvicinati per vedere le stazioni meteo');
    await tick(1);
    expect(el().textContent).toContain('Avvicinati per vedere i POI e le stazioni meteo');
    offered.update((layers) => [...layers, { id: 'webcams', label: 'Webcam', on: true }]);
    await settle(fixture);
    expect(el().textContent).toContain(
      'Avvicinati per vedere i POI, le stazioni meteo e le webcam',
    );
  });
});
