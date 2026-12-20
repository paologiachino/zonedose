import { Component, input } from '@angular/core';

import { PageHeader } from '../page-header';

/**
 * The navy band a page opens with, like the dashboard's recovery block: trail,
 * heading and subtitle in white. Content marked `bandActions` sits on the
 * right of the heading; everything else goes under it.
 */
@Component({
  selector: 'app-page-band',
  imports: [PageHeader],
  host: {
    class:
      'flex flex-col gap-7 rounded-band-sm bg-navy px-5 py-7 text-white shadow-band md:rounded-band md:px-9 md:pt-8 md:pb-9',
  },
  template: `
    <app-page-header
      tone="dark"
      align="start"
      [trail]="trail()"
      [heading]="heading()"
      [subtitle]="subtitle()"
    >
      <ng-content select="[bandActions]" />
    </app-page-header>
    <ng-content />
  `,
})
export class PageBand {
  readonly trail = input.required<readonly string[]>();
  readonly heading = input.required<string>();
  readonly subtitle = input<string>();
}
