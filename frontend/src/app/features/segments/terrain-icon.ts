import { Component, computed, input } from '@angular/core';

import type { SegmentTerrain } from './segments.format';

/** Seen from the side: a ramp to climb, one to go down, a flat road. */
const RAMPS: Record<SegmentTerrain, string> = {
  climb: 'M2.500 16h15V5z',
  descent: 'M2.500 16h15L2.500 5z',
  flat: 'M2.500 12.500h15V16h-15z',
};

/** What a segment is like to cover, beside the word that says it. */
@Component({
  selector: 'app-terrain-icon',
  host: { class: 'inline-block shrink-0', 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 20 20" class="h-full w-full">
      <path
        [attr.d]="path()"
        fill="currentColor"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linejoin="round"
      />
    </svg>
  `,
})
export class TerrainIcon {
  readonly terrain = input.required<SegmentTerrain>();
  protected readonly path = computed(() => RAMPS[this.terrain()]);
}
