import { Component, inject, output } from '@angular/core';

import { MAP_BUTTON } from '../../shared/map/open-map-panel';
import { SYMBOLS } from './poi-signs';
import { PoiStore } from './poi.store';

/**
 * The button that brings a map to the person's home, one of those of MapButtons: only for who has
 * a point of interest of that kind, on a page with a PoiStore.
 */
@Component({
  selector: 'app-home-button',
  // Without the button, no gap in the column
  host: { class: 'block empty:hidden' },
  template: `
    @if (store?.home(); as home) {
      <button
        type="button"
        aria-label="Vai a Casa"
        title="Vai a Casa"
        class="bg-white text-navy hover:bg-pearl"
        [class]="look"
        (click)="pressed.emit([home.lon, home.lat])"
      >
        <svg aria-hidden="true" viewBox="-10 -10.5 20 20" class="h-5 w-5">
          <path [attr.d]="house" fill="currentColor" />
        </svg>
      </button>
    }
  `,
})
export class HomeButton {
  /** Where the home is: longitude and latitude. */
  readonly pressed = output<readonly [number, number]>();

  protected readonly store = inject(PoiStore, { optional: true });
  protected readonly look = MAP_BUTTON;
  protected readonly house = SYMBOLS.home.fill;

  constructor() {
    // Also where no point of interest is switched on
    this.store?.loadOwn();
  }
}
