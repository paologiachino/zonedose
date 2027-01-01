import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';

import { badge, button } from '../../shared/ui/ui-classes';
import { formatNumber } from '../activities/format';
import { AttachmentsStore } from '../attachments/attachments.store';
import { PoiActions } from './poi-actions';
import { PoiForm } from './poi-form';
import { PoiIcon } from './poi-icon';
import type { Poi } from './poi.service';
import { KIND_NAMES } from './poi.store';

/** One's own points of interest, with what can be done with each. */
@Component({
  selector: 'app-poi-list',
  imports: [PoiActions, PoiForm, PoiIcon],
  host: { class: 'block' },
  // Of the one being changed
  providers: [AttachmentsStore],
  template: `
    <ul aria-label="I miei POI" class="flex flex-col gap-3">
      @for (p of pois(); track p.id) {
        <li class="rounded-2xl border border-hairline bg-white p-4">
          @if (editing() === p.id) {
            <app-poi-form [target]="p" (saved)="editing.set(null)" (closed)="editing.set(null)" />
          } @else {
            <div class="flex items-start gap-3">
              <app-poi-icon class="h-10 w-8" source="mine" [kind]="p.kind" />
              <div class="min-w-0 flex-1">
                <p class="font-bold wrap-anywhere">{{ p.name }}</p>
                <p class="text-sm text-muted">
                  {{ kinds[p.kind] }}
                  @if (p.altitude_m !== null) {
                    · {{ altitude(p.altitude_m) }}
                  }
                  @if (p.shared) {
                    <span class="ml-1" [class]="shared">Condiviso</span>
                  }
                </p>
                @if (p.note; as note) {
                  <p class="mt-1 text-sm wrap-anywhere whitespace-pre-line">{{ note }}</p>
                }
              </div>
              <button
                type="button"
                title="Centra sulla mappa"
                [class]="secondary"
                [attr.aria-label]="'Centra sulla mappa: ' + p.name"
                (click)="centered.emit(p)"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5" fill="none">
                  <circle cx="10" cy="10" r="5" stroke="currentColor" stroke-width="1.8" />
                  <path
                    d="M10 1.5v4M10 14.5v4M1.5 10h4M14.5 10h4"
                    stroke="currentColor"
                    stroke-width="1.8"
                  />
                </svg>
              </button>
            </div>
            <app-poi-actions class="mt-3" [poi]="p" (edit)="editing.set(p.id)" />
          }
        </li>
      }
    </ul>
  `,
})
export class PoiList {
  readonly pois = input.required<readonly Poi[]>();
  readonly centered = output<Poi>();

  /** The one being changed. */
  protected readonly editing = signal<number | null>(null);
  protected readonly kinds = KIND_NAMES;
  protected readonly altitude = (m: number) => formatNumber(m, 'm');
  protected readonly shared = badge();
  protected readonly secondary = button('secondary');

  constructor() {
    const attachments = inject(AttachmentsStore);
    effect(() => {
      const id = this.editing();
      // Closed while photos are still going: the others go too
      if (id !== null) {
        untracked(() => void attachments.show({ on: 'poi', id }));
      }
    });
  }
}
