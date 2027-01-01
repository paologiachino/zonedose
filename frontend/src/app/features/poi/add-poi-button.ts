import { Component, inject } from '@angular/core';

import { MAP_BUTTON } from '../../shared/map/open-map-panel';
import { AddPoi } from './add-poi';
import { DROP, HEAD, SYMBOLS, VIEW_BOX } from './poi-signs';

/** The button that asks the map for the place of a new point of interest; one of those of MapButtons. */
@Component({
  selector: 'app-add-poi-button',
  host: { class: 'block' },
  template: `
    <button
      type="button"
      aria-label="Aggiungi POI"
      title="Aggiungi POI"
      [class]="look"
      [class.bg-navy]="adding.choosing()"
      [class.text-white]="adding.choosing()"
      [class.bg-white]="!adding.choosing()"
      [class.text-navy]="!adding.choosing()"
      [class.hover:bg-pearl]="!adding.choosing()"
      [attr.aria-pressed]="adding.choosing()"
      (click)="adding.toggle()"
    >
      <svg aria-hidden="true" [attr.viewBox]="box" class="h-6 w-5" fill="none">
        <g stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path [attr.d]="drop" />
          <path [attr.d]="plus" [attr.transform]="'translate(0 ' + -head + ')'" />
        </g>
      </svg>
    </button>
  `,
})
export class AddPoiButton {
  protected readonly adding = inject(AddPoi);
  protected readonly look = MAP_BUTTON;
  protected readonly box = VIEW_BOX;
  protected readonly drop = DROP;
  protected readonly plus = SYMBOLS.new.line;
  protected readonly head = HEAD;
}
