import { Component, computed, ElementRef, inject, input, viewChild } from '@angular/core';

import { MAP_STYLES, MapStyleChoice, MapStyleId } from './map-styles';
import { MAP_BUTTON, MAP_NOTICE, MAP_PANEL, OpenMapPanel } from './open-map-panel';

/** The button with the styles of the maps, one of those of MapButtons. */
@Component({
  selector: 'app-map-style-menu',
  host: { class: 'block', '(keydown.escape)': 'escape($event)' },
  template: `
    <button
      #button
      type="button"
      aria-label="Stile della mappa"
      title="Stile della mappa"
      aria-controls="map-styles"
      class="bg-white text-navy hover:bg-pearl"
      [class]="ui.button"
      [attr.aria-expanded]="open()"
      (click)="panel.toggle('style')"
    >
      <!-- Sheets one over the other -->
      <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5" fill="none">
        <path
          d="m10 2.5 7.500 4-7.500 4-7.500-4zM2.500 10l7.500 4 7.500-4M2.500 13.500l7.500 4 7.500-4"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
      </svg>
    </button>
    <p role="status" [class]="ui.notice">
      @if (failed() && panel.open() === null) {
        Stile non disponibile in questo momento.
      }
    </p>
    @if (open()) {
      <div
        id="map-styles"
        role="group"
        aria-label="Stile della mappa"
        class="w-44"
        [class]="ui.panel"
      >
        @for (style of styles; track style.id) {
          <button
            type="button"
            class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-pearl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
            [class.font-bold]="style.id === choice.chosen()"
            [attr.aria-pressed]="style.id === choice.chosen()"
            (click)="choose(style.id)"
          >
            {{ style.label }}
            @if (style.id === choice.chosen()) {
              <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
                <path d="m3 8.500 3.500 3.500L13 4.500" stroke="currentColor" stroke-width="2" />
              </svg>
            }
          </button>
        }
      </div>
    }
  `,
})
export class MapStyleMenu {
  /** Whether the style chosen could not be loaded: the map is still the one before. */
  readonly failed = input(false);

  protected readonly choice = inject(MapStyleChoice);
  protected readonly panel = inject(OpenMapPanel);
  protected readonly open = computed(() => this.panel.open() === 'style');
  protected readonly styles = MAP_STYLES;
  protected readonly ui = { button: MAP_BUTTON, panel: MAP_PANEL, notice: MAP_NOTICE };
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');

  protected choose(id: MapStyleId): void {
    this.choice.choose(id);
    this.close();
  }

  protected escape(event: Event): void {
    if (this.open()) {
      event.stopPropagation();
      this.close();
    }
  }

  private close(): void {
    this.panel.open.set(null);
    this.button().nativeElement.focus();
  }
}
