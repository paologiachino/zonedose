import { DatePipe } from '@angular/common';
import { Component, input, output } from '@angular/core';

import { formatNumber } from '../activities/format';
import { Met, NEAR_M } from './met';
import { PoiIcon } from './poi-icon';
import { KIND_NAMES, MapPoi } from './poi.store';

/** Passages listed one by one; laps can be many more. */
const LISTED = 3;

/** The points of interest a track went by, each with where and when. */
@Component({
  selector: 'app-met-list',
  imports: [DatePipe, PoiIcon],
  host: { class: 'block' },
  template: `
    <section
      aria-labelledby="met-title"
      [class]="bare() ? '' : 'overflow-hidden rounded-2xl border border-hairline bg-white'"
    >
      <h3 id="met-title" class="px-4 py-3 text-sm font-bold" [class.sr-only]="bare()">
        POI incrociati ({{ met().length }})
      </h3>
      @if (met().length === 0) {
        <p class="px-4 pb-3 text-sm text-muted">Nessuno di quelli accesi è vicino al tracciato.</p>
      } @else {
        <ul>
          @for (m of met(); track m.poi.key) {
            <li class="border-t border-hairline">
              <button
                type="button"
                title="Centra sulla mappa"
                class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-pearl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy aria-pressed:bg-pearl"
                [attr.aria-pressed]="m.poi.key === open()"
                (click)="picked.emit(m.poi)"
              >
                <app-poi-icon class="h-9 w-7" [source]="m.poi.source" [kind]="m.poi.kind" />
                <span class="min-w-0 flex-1">
                  <span class="block font-bold wrap-anywhere">{{ m.poi.name }}</span>
                  <span class="block text-sm text-muted">{{ about(m) }}</span>
                </span>
                <span class="shrink-0 text-right text-sm tabular-nums">
                  @for (p of m.passages.slice(0, listed); track $index) {
                    <span class="block">
                      <span class="font-bold">km {{ km(p.metres) }}</span>
                      <span class="text-muted"> · {{ p.at | date: 'HH:mm' }}</span>
                    </span>
                  }
                  @if (m.passages.length - listed; as more) {
                    @if (more > 0) {
                      <span class="block text-muted">{{
                        more === 1 ? 'e un’altra volta' : 'e altre ' + more + ' volte'
                      }}</span>
                    }
                  }
                </span>
              </button>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class MetList {
  readonly met = input.required<readonly Met[]>();
  /** The key of the one whose card is open. */
  readonly open = input<string | null>(null);
  /** Without its frame and title, for a place that has them already. */
  readonly bare = input(false);
  readonly picked = output<MapPoi>();

  protected readonly listed = LISTED;
  protected readonly km = (metres: number) => formatNumber(metres / 1000, '', 1);

  protected about({ poi, away }: Met): string {
    return [
      KIND_NAMES[poi.kind],
      // The unit stays with its number
      poi.altitude === null ? null : formatNumber(poi.altitude, 'm').replace(' ', '\u00a0'),
      // Only a lake can be farther
      away > NEAR_M ? `a ${Math.round(away / 10) * 10} m dal tracciato` : null,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  }
}
