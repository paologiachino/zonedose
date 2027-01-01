import { Component, computed, inject, input } from '@angular/core';

import { StationPopover } from '../routes/station-popover';
import { WebcamPopover } from '../webcams/webcam-popover';
import { MapLayers } from './map-layers';
import type { PlaceId } from './map-signs';

/** What is known of a place of the map: the values of a weather station, or what a webcam sees. */
@Component({
  selector: 'app-place-popover',
  imports: [StationPopover, WebcamPopover],
  template: `
    @if (webcam(); as w) {
      <app-webcam-popover [webcam]="w" />
    } @else if (station(); as id) {
      <!-- Only then: a page without the weather has no store for it -->
      <app-station-popover [station]="id" />
    }
  `,
})
export class PlacePopover {
  readonly place = input.required<PlaceId | null>();

  private readonly layers = inject(MapLayers);
  protected readonly webcam = computed(() => this.layers.webcam(this.place()));
  protected readonly station = computed(() => {
    const id = this.place();
    return this.layers.stations().some((s) => s.id === id) && typeof id === 'number' ? id : null;
  });
}
