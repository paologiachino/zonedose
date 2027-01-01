import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';

import { MAP_BUTTON, MAP_PANEL, OpenMapPanel } from '../../shared/map/open-map-panel';
import { LINK, SWITCH } from '../../shared/ui/ui-classes';
import { PoiIcon } from '../poi/poi-icon';
import { POI_TOGGLES, PoiStore } from '../poi/poi.store';
import { Layer, MapLayers } from './map-layers';
import { WEATHER, WEBCAM } from './map-signs';

/** Between the menu and the edges of the map. */
const MARGIN = 20;
/** "i POI, le stazioni meteo e le webcam". */
const LIST = new Intl.ListFormat('it');

/**
 * The button on a map with what it can show, one of those of MapButtons: the points of interest,
 * and the segments, the weather and the webcams where the page provides MapLayers.
 */
@Component({
  selector: 'app-layers-panel',
  imports: [PoiIcon],
  host: { class: 'block', '(keydown.escape)': 'close($event)' },
  template: `
    <button
      #button
      type="button"
      aria-label="Cosa mostra la mappa"
      title="Cosa mostra la mappa"
      aria-controls="layers-panel"
      [class]="
        ui.button + (someOn() ? ' bg-navy text-white' : ' bg-white text-navy hover:bg-pearl')
      "
      [attr.aria-expanded]="open()"
      (click)="toggle()"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5" fill="none">
        <path
          d="M10 18c-1-2.500-5.500-5.500-5.500-10a5.500 5.500 0 0 1 11 0c0 4.500-4.500 7.500-5.500 10z"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linejoin="round"
        />
        <circle cx="10" cy="8" r="1.800" fill="currentColor" />
      </svg>
    </button>
    @if (open()) {
      <div id="layers-panel" class="w-64" [class]="ui.panel" [style.max-height.px]="height()">
        <fieldset>
          <legend class="sr-only">Punti di interesse</legend>
          <label class="font-bold" [class]="ui.row">
            <span class="flex-1">Tutti i POI</span>
            <input
              type="checkbox"
              role="switch"
              [class]="ui.switch"
              [checked]="store.allShown()"
              (change)="store.toggleAll()"
            />
          </label>
          @for (t of toggles; track t.id) {
            <label [class]="ui.row">
              <!-- What the drops on the map mean -->
              @if (t.id === 'mine' || t.id === 'shared') {
                <app-poi-icon class="h-6 w-5" [source]="t.id" />
              } @else {
                <app-poi-icon class="h-6 w-5" source="osm" [kind]="t.id" />
              }
              <span class="flex-1">{{ t.label }}</span>
              <input
                type="checkbox"
                role="switch"
                [class]="ui.switch"
                [checked]="store.shown().has(t.id)"
                (change)="store.toggle(t.id)"
              />
            </label>
          }
        </fieldset>
        <div role="status" class="px-2 text-muted">
          @if (tooFar(); as what) {
            <p class="py-1">Avvicinati per vedere {{ what }}</p>
          }
          @if (store.loading()) {
            <p class="py-1">Caricamento…</p>
          } @else if (store.failed()) {
            <p class="py-1">
              Non tutto è arrivato dal server.
              <button type="button" [class]="link" (click)="store.retry()">Riprova</button>
            </p>
          }
          @if (store.noPlaces()) {
            <p class="py-1">I luoghi di OpenStreetMap non sono ancora disponibili.</p>
          }
        </div>
        @if (layers && layers.offered().length > 0) {
          <fieldset class="mt-1 border-t border-hairline pt-1">
            <legend class="sr-only">Altro sulla mappa</legend>
            @for (layer of layers.offered(); track layer.id) {
              <label [class]="ui.row">
                <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5" fill="none">
                  @if (layer.id === 'segments') {
                    <path
                      d="M3 15c4 0 3-8 7-8s3 4 7-2"
                      stroke="currentColor"
                      stroke-width="3"
                      stroke-opacity="0.55"
                      stroke-linecap="round"
                    />
                  } @else {
                    <path
                      [attr.d]="layer.id === 'webcams' ? webcam : weather"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  }
                </svg>
                <span class="flex-1">{{ layer.label }}</span>
                <input
                  type="checkbox"
                  role="switch"
                  [class]="ui.switch"
                  [checked]="layer.on"
                  (change)="layers.toggle(layer.id)"
                />
              </label>
            }
          </fieldset>
          <div role="status" class="px-2 text-muted">
            @for (note of layers.notes(); track note.layer) {
              <p class="py-1">
                {{ note.text }}
                @if (note.retry) {
                  <button type="button" [class]="link" (click)="layers.retry(note.layer)">
                    Riprova
                  </button>
                }
              </p>
            }
          </div>
        }
      </div>
    }
  `,
})
export class LayersPanel {
  protected readonly store = inject(PoiStore);
  protected readonly layers = inject(MapLayers, { optional: true });
  protected readonly panel = inject(OpenMapPanel);
  /** Whether the map is too far for the points of interest, the stations and the webcams to be on it. */
  readonly far = input(false);
  /** What is switched on and not on the map for that. */
  protected readonly tooFar = computed(() => {
    const on = (id: Layer) => this.layers?.offered().some((l) => l.id === id && l.on) ?? false;
    const what = [
      this.store.shown().size > 0 && 'i POI',
      on('weather') && 'le stazioni meteo',
      on('webcams') && 'le webcam',
    ].filter((name) => name !== false);
    return this.far() ? LIST.format(what) : '';
  });
  protected readonly someOn = computed(
    () => this.store.shown().size > 0 || (this.layers?.offered().some((l) => l.on) ?? false),
  );

  protected readonly toggles = POI_TOGGLES;
  protected readonly weather = WEATHER;
  protected readonly webcam = WEBCAM;
  protected readonly link = LINK;
  protected readonly ui = {
    button: MAP_BUTTON,
    panel: MAP_PANEL,
    switch: SWITCH,
    row: 'flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-pearl',
  };
  protected readonly open = computed(() => this.panel.open() === 'layers');
  /** A low map cuts what is longer than it: the menu scrolls instead. */
  protected readonly height = signal<number | null>(null);
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected toggle(): void {
    const map = this.host.closest('app-map-buttons')?.parentElement;
    this.height.set(map?.clientHeight ? map.clientHeight - MARGIN : null);
    this.panel.toggle('layers');
  }

  protected close(event: Event): void {
    if (this.open()) {
      event.stopPropagation();
      this.panel.open.set(null);
      this.button().nativeElement.focus();
    }
  }
}
