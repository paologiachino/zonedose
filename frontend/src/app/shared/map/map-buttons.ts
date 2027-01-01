import { Component, input } from '@angular/core';

import { MapStyleMenu } from './map-style-menu';
import { OpenMapPanel } from './open-map-panel';

/**
 * The buttons of a map under those of its zoom, at the right: its style, and what else is put in
 * here. What they open is beside the zoom, over the map, one at a time.
 */
@Component({
  selector: 'app-map-buttons',
  imports: [MapStyleMenu],
  providers: [OpenMapPanel],
  host: {
    // MapLibre's own are 10 px from the edges, each 36 px high (styles.css)
    class:
      'pointer-events-none absolute top-2.5 right-2.5 z-3 flex flex-col gap-2 *:pointer-events-auto',
    '[class]': "compass() ? 'pt-[7.25rem]' : 'pt-20'",
  },
  template: `
    <app-map-style-menu [failed]="failed()" />
    <ng-content />
  `,
})
export class MapButtons {
  /** Whether there is a compass under the zoom. */
  readonly compass = input(false);
  /** Whether the style chosen could not be loaded: the map is still the one before. */
  readonly failed = input(false);
}
