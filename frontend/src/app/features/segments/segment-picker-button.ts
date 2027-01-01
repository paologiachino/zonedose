import { Component, inject } from '@angular/core';

import { MAP_BUTTON } from '../../shared/map/open-map-panel';
import { SegmentPicker } from './segment-picker';

/** The button that asks the map for the two ends of a new segment; one of those of MapButtons. */
@Component({
  selector: 'app-segment-picker-button',
  host: { class: 'block' },
  template: `
    <button
      type="button"
      aria-label="Scegli un segmento sulla mappa"
      title="Crea segmento"
      [class]="look"
      [class.bg-navy]="on()"
      [class.text-white]="on()"
      [class.bg-white]="!on()"
      [class.text-navy]="!on()"
      [class.hover:bg-pearl]="!on()"
      [attr.aria-pressed]="on()"
      (click)="picker.toggle()"
    >
      <!-- A stretch between its two ends -->
      <svg aria-hidden="true" viewBox="0 0 24 24" class="h-6 w-6" fill="none">
        <g stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="5" cy="19" r="2.5" />
          <circle cx="19" cy="5" r="2.5" />
          <path d="M7.5 18.5c9 0 0-12 9-13" />
        </g>
      </svg>
    </button>
  `,
})
export class SegmentPickerButton {
  protected readonly picker = inject(SegmentPicker);
  protected readonly look = MAP_BUTTON;
  protected readonly on = () => this.picker.step() !== null;
}
