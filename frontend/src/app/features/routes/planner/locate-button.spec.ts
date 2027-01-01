import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../../testing/settle';
import { OpenMapPanel } from '../../../shared/map/open-map-panel';
import type { Place } from './drawing';
import { LocateButton } from './locate-button';

@Component({
  imports: [LocateButton],
  template: `<app-locate-button (found)="places.push($event)" />`,
})
class Host {
  readonly places: Place[] = [];
}

describe('LocateButton', () => {
  let fixture: ComponentFixture<Host>;
  const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>();
  const button = () => (fixture.nativeElement as HTMLElement).querySelector('button');
  const status = () =>
    (fixture.nativeElement as HTMLElement).querySelector('[role=status]')?.textContent?.trim();
  const found = (longitude: number, latitude: number) =>
    getCurrentPosition.mock.lastCall![0]({
      coords: { longitude, latitude },
    } as GeolocationPosition);
  const refused = (code: number) =>
    getCurrentPosition.mock.lastCall![1]!({ code } as GeolocationPositionError);

  async function open(geolocation: unknown = { getCurrentPosition }): Promise<void> {
    getCurrentPosition.mockReset();
    vi.stubGlobal('navigator', { geolocation });
    TestBed.configureTestingModule({ providers: [OpenMapPanel] });
    fixture = TestBed.createComponent(Host);
    await settle(fixture);
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks the browser only once pressed, and says where one is', async () => {
    await open();
    expect(button()?.getAttribute('aria-label')).toBe('La mia posizione');
    // Really empty, or its box would be seen
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role=status]:empty'),
    ).toBeTruthy();
    expect(getCurrentPosition).not.toHaveBeenCalled();

    button()!.click();
    await settle(fixture);
    expect(button()?.getAttribute('aria-busy')).toBe('true');
    expect(getCurrentPosition.mock.lastCall![2]).toEqual({
      enableHighAccuracy: true,
      timeout: 10_000,
      maximumAge: 60_000,
    });

    found(7.32, 45.74);
    await settle(fixture);
    expect(fixture.componentInstance.places).toEqual([[7.32, 45.74]]);
    expect(button()?.getAttribute('aria-busy')).toBe('false');
    expect(status()).toBe('');
  });

  it('asks once while it is looking', async () => {
    await open();
    button()!.click();
    button()!.click();
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    found(7.32, 45.74);
    button()!.click();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it('says why there is no position, until the next press', async () => {
    await open();
    button()!.click();
    refused(1);
    await settle(fixture);
    expect(status()).toBe('Il browser non permette di leggere la posizione.');

    button()!.click();
    await settle(fixture);
    expect(status()).toBe('');
    for (const code of [2, 3]) {
      refused(code);
      await settle(fixture);
      expect(status()).toBe('Posizione non trovata. Riprova.');
      button()!.click();
    }
    expect(fixture.componentInstance.places).toEqual([]);
  });

  it('takes the message away after a while', async () => {
    await open();
    vi.useFakeTimers();
    button()!.click();
    refused(2);
    fixture.detectChanges();
    expect(status()).not.toBe('');
    vi.advanceTimersByTime(8_000);
    fixture.detectChanges();
    expect(status()).toBe('');
  });

  it('says nothing to a page that was left', async () => {
    await open();
    button()!.click();
    fixture.destroy();
    expect(() => found(7.32, 45.74)).not.toThrow();
    expect(fixture.componentInstance.places).toEqual([]);
  });

  it('is not there in a browser without it', async () => {
    await open(null);
    expect(button()).toBeNull();
  });
});
