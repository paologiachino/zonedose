import { Component, input, output } from '@angular/core';

import { button } from '../../shared/ui/ui-classes';
import type { TrackRange } from '../activities/elevation';

/** How far a press on a button moves an end. */
const STEP_M = 50;

/** Moves the two ends of a stretch a little at a time: on a long one a pixel is tens of metres. */
@Component({
  selector: 'app-end-buttons',
  host: { class: 'flex flex-wrap items-center gap-x-6 gap-y-2 text-sm' },
  template: `
    @for (e of ends; track e.end) {
      <div class="flex items-center gap-2">
        <span class="text-muted">{{ e.label }}</span>
        <button
          type="button"
          [class]="small"
          [attr.aria-label]="e.name + ' ' + step + ' m indietro'"
          [disabled]="disabled()"
          (click)="move.emit({ end: e.end, by: -step })"
        >
          −{{ step }} m
        </button>
        <button
          type="button"
          [class]="small"
          [attr.aria-label]="e.name + ' ' + step + ' m avanti'"
          [disabled]="disabled()"
          (click)="move.emit({ end: e.end, by: step })"
        >
          +{{ step }} m
        </button>
      </div>
    }
  `,
})
export class EndButtons {
  readonly disabled = input(false);
  readonly move = output<{ end: keyof TrackRange; by: number }>();

  protected readonly step = STEP_M;
  protected readonly ends: readonly { end: keyof TrackRange; label: string; name: string }[] = [
    { end: 'from', label: 'Inizio', name: "Sposta l'inizio" },
    { end: 'to', label: 'Fine', name: 'Sposta la fine' },
  ];
  /** Secondary, smaller. */
  protected readonly small = `${button('secondary')} px-2.5! py-1!`;
}
