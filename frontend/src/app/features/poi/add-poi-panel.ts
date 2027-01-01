import { Component, inject, input, output } from '@angular/core';

import { button } from '../../shared/ui/ui-classes';
import { AddPoi } from './add-poi';
import { PoiForm } from './poi-form';

/** Under the map, or over a large one: what there is to do to add a point of interest. */
@Component({
  selector: 'app-add-poi-panel',
  imports: [PoiForm],
  host: { class: 'block' },
  template: `
    @if (adding.form(); as place) {
      <app-poi-form [target]="place" (saved)="saved.emit($event)" (closed)="adding.close()" />
    } @else if (adding.asking()) {
      <div role="group" aria-label="Punto sulla mappa" [class]="ui.box">
        <button type="button" [class]="ui.primary" (click)="adding.write()">
          Salva un POI qui
        </button>
        <button type="button" [class]="ui.secondary" (click)="adding.close()">Annulla</button>
      </div>
    } @else if (adding.choosing()) {
      <div [class]="ui.box">
        <p role="status" class="min-w-0 flex-1 text-sm font-bold">
          Tocca sulla mappa il punto da salvare.
        </p>
        <button type="button" [class]="ui.secondary" (click)="adding.close()">Annulla</button>
      </div>
    } @else if (adding.said(); as text) {
      <p role="status" [class]="ui.box + ' text-sm font-bold text-ok'">{{ text }}</p>
    } @else if (hint()) {
      <p class="text-sm text-muted">
        Per salvare un POI premi la mappa con il tasto destro, o tieni premuto sul telefono.
      </p>
    }
  `,
})
export class AddPoiPanel {
  /** Says how it is done while nothing is going on. */
  readonly hint = input(false);
  /** Saved, with this name. */
  readonly saved = output<string>();

  protected readonly adding = inject(AddPoi);
  protected readonly ui = {
    box: 'flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-white p-3',
    primary: button('primary'),
    secondary: button('secondary'),
  };
}
