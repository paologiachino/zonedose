import { afterNextRender, Component, computed, ElementRef, inject, viewChild } from '@angular/core';

import { FullMapView } from './full-map-view';
import { MAP_BUTTON } from './open-map-panel';

/** The button that makes the map as large as the window, and back; one of those of MapButtons. */
@Component({
  selector: 'app-full-map-button',
  host: { class: 'block' },
  template: `
    <button
      #button
      type="button"
      class="bg-white text-navy hover:bg-pearl"
      [class]="look"
      [attr.aria-label]="label()"
      [title]="label()"
      (click)="view.toggle()"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5" fill="none">
        <path
          [attr.d]="
            view.full()
              ? 'M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5'
              : 'M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5'
          "
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  `,
})
export class FullMapButton {
  protected readonly view = inject(FullMapView);
  protected readonly look = MAP_BUTTON;
  protected readonly label = computed(() =>
    this.view.full() ? 'Riduci la mappa' : 'Mappa a schermo intero',
  );
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');

  constructor() {
    afterNextRender(() => {
      if (!this.view.arrived()) {
        return;
      }
      // The button that was pressed went away with its map: the page goes on from this one
      const button = this.button().nativeElement;
      button.focus({ preventScroll: true });
      if (!this.view.full()) {
        // Optional call: jsdom has no scrollIntoView
        button.closest('app-track-map')?.scrollIntoView?.({ block: 'center' });
      }
    });
  }
}
