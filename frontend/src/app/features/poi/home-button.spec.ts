import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { poi } from '../../../testing/poi';
import { settle } from '../../../testing/settle';
import { HomeButton } from './home-button';
import type { Poi } from './poi.service';
import { PoiStore } from './poi.store';

const HOME = poi({ id: 3, kind: 'home', name: 'Casa sintetica', lon: 7.4, lat: 45.6 });

@Component({
  imports: [HomeButton],
  template: `<app-home-button (pressed)="places.push($event)" />`,
})
class Host {
  readonly places: (readonly [number, number])[] = [];
}

describe('HomeButton', () => {
  let fixture: ComponentFixture<Host>;
  let backend: HttpTestingController;
  const button = () => (fixture.nativeElement as HTMLElement).querySelector('button');

  function open(withStore = true): void {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ...(withStore ? [PoiStore] : []),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  }
  async function answer(list: Poi[]): Promise<void> {
    backend.expectOne('/api/poi').flush(list);
    await settle(fixture);
  }

  afterEach(() => backend.verify());

  it('says where the home is', async () => {
    open();
    expect(button()).toBeNull();
    await answer([poi(), HOME]);
    expect(button()?.getAttribute('aria-label')).toBe('Vai a Casa');
    button()!.click();
    expect(fixture.componentInstance.places).toEqual([[7.4, 45.6]]);
  });

  it('goes to the latest of two, the first of the list', async () => {
    open();
    await answer([poi({ ...HOME, id: 9, lon: 7.5 }), HOME]);
    button()!.click();
    expect(fixture.componentInstance.places).toEqual([[7.5, 45.6]]);
  });

  it('is not there without a home, and comes and goes with it', async () => {
    open();
    await answer([poi()]);
    expect(button()).toBeNull();

    const saving = TestBed.inject(PoiStore).save(HOME);
    backend.expectOne({ method: 'POST', url: '/api/poi' }).flush(HOME);
    await saving;
    await settle(fixture);
    expect(button()).not.toBeNull();

    const removing = TestBed.inject(PoiStore).remove(HOME.id);
    backend.expectOne({ method: 'DELETE', url: '/api/poi/3' }).flush(null);
    await removing;
    await settle(fixture);
    expect(button()).toBeNull();
  });

  it('is not there when the list does not come', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    open();
    backend.expectOne('/api/poi').flush(null, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);
    expect(button()).toBeNull();
  });

  it('asks nothing on a page without points of interest', async () => {
    open(false);
    await settle(fixture);
    expect(button()).toBeNull();
  });
});
