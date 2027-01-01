import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { settle } from '../../../testing/settle';
import { BoxSection } from './box-section';
import { FullMap } from './full-map';
import { FullMapView } from './full-map-view';

@Component({
  imports: [BoxSection, FullMap],
  providers: [FullMapView],
  template: `
    <app-full-map heading="Synthetic" [figures]="figures" [charts]="charts">
      <p>the map</p>
      <ng-template #details>
        <app-box-section heading="First" [open]="true"
          ><ng-template><p id="first">one</p></ng-template></app-box-section
        >
        <app-box-section heading="Second"
          ><ng-template><p id="second">two</p></ng-template></app-box-section
        >
      </ng-template>
      <ng-template #chart let-key
        ><p id="chart">{{ key }}</p></ng-template
      >
      <ng-template #touched />
    </app-full-map>
  `,
})
class Host {
  readonly figures = [{ label: 'Distanza', value: '10 km' }];
  readonly charts = [
    { value: 'a', label: 'Chart A' },
    { value: 'b', label: 'Chart B' },
  ];
}

describe('FullMap', () => {
  let fixture: ComponentFixture<Host>;
  const el = () => fixture.nativeElement as HTMLElement;
  const press = async (name: string) => {
    [...el().querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!.click();
    await settle(fixture);
  };
  const create = async (wide: boolean) => {
    vi.stubGlobal('matchMedia', () => ({
      matches: wide,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(Host);
    await settle(fixture);
  };
  afterEach(() => vi.unstubAllGlobals());

  it('has a box with the sections and one with a chart at a time', async () => {
    await create(true);
    expect(el().querySelector('h1')!.textContent).toContain('Synthetic');
    expect(el().querySelector('#first')).not.toBeNull();
    expect(el().querySelector('#second')).toBeNull();
    await press('Second');
    expect(el().querySelector('#second')).not.toBeNull();
    expect(el().querySelector('#chart')!.textContent).toBe('a');
    // The chart asked for is seen also when its box was closed
    await press('Grafici');
    await press('Chart B');
    expect(el().querySelector('#chart')!.textContent).toBe('b');
    expect(el().querySelector('#chart')!.closest('.hidden')).toBeNull();
  });

  it('has one panel under the map on a phone, down at first', async () => {
    await create(false);
    const panel = el().querySelector<HTMLElement>('#full-map-panel')!;
    expect(panel.hidden).toBe(true);
    const bar = el().querySelector<HTMLButtonElement>('[aria-controls=full-map-panel]')!;
    expect(bar.textContent).toContain('Distanza');
    bar.click();
    await settle(fixture);
    expect(panel.hidden).toBe(false);
    expect(el().querySelector('#chart')).toBeNull();
    await press('Chart B');
    expect(el().querySelector('#chart')!.textContent).toBe('b');
  });
});
