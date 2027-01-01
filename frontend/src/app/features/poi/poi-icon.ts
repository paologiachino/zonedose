import { Component, computed, input } from '@angular/core';

import { COLOURS, DROP, HEAD, SYMBOLS, VIEW_BOX } from './poi-signs';
import type { PoiKind } from './poi.service';
import type { MapPoi } from './poi.store';

/**
 * The sign of a point of interest outside the maps: beside its name, and in the panel, where it
 * says what the ones on the map mean. Always next to words that say the same.
 */
@Component({
  selector: 'app-poi-icon',
  host: { class: 'block shrink-0', 'aria-hidden': 'true' },
  template: `
    <svg [attr.viewBox]="box" class="h-full w-full">
      <path
        [attr.d]="drop"
        [attr.fill]="colours().drop"
        [attr.stroke]="colours().edge"
        stroke-width="2"
      />
      @if (symbol(); as s) {
        <g [attr.transform]="'translate(0 ' + -head + ')'">
          @if (s.line) {
            <path
              [attr.d]="s.line"
              fill="none"
              [attr.stroke]="colours().symbol"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          }
          @if (s.fill) {
            <path [attr.d]="s.fill" [attr.fill]="colours().symbol" />
          }
        </g>
      }
    </svg>
  `,
})
export class PoiIcon {
  readonly source = input.required<MapPoi['source'] | 'new'>();
  /** Without one, the drop alone: any kind. */
  readonly kind = input<PoiKind | null>(null);

  protected readonly colours = computed(() => COLOURS[this.source()]);
  protected readonly symbol = computed(() => {
    const kind = this.source() === 'new' ? 'new' : this.kind();
    return kind && SYMBOLS[kind];
  });
  protected readonly box = VIEW_BOX;
  protected readonly drop = DROP;
  protected readonly head = HEAD;
}
