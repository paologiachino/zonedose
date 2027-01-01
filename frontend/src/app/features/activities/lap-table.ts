import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';

import { button } from '../../shared/ui/ui-classes';
import { GarminLaps, GarminService, Sport } from '../garmin/garmin.service';
import { lapColumns } from './laps';

/**
 * The laps of an activity: a table where there is room, a card each where there is not. The warm-up
 * is one or more laps from the start, so only the next one can join it, and only its last one leave.
 */
@Component({
  selector: 'app-lap-table',
  host: { class: '@container block' },
  template: `
    <!-- The roles stay when the rows are laid out as cards -->
    <div class="overflow-hidden rounded-2xl border border-hairline bg-white">
      <table role="table" aria-label="Lap" class="w-full text-sm @max-3xl:block">
        <thead role="rowgroup" class="text-left text-xs text-muted @max-3xl:sr-only">
          <tr role="row">
            <th role="columnheader" scope="col" class="px-3 py-2.5">Lap</th>
            @for (c of columns(); track c.label) {
              <th role="columnheader" scope="col" class="px-2 py-2.5">{{ c.label }}</th>
            }
            <th role="columnheader" scope="col" class="px-3 py-2.5">
              <span class="sr-only">Riscaldamento</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" class="@max-3xl:block">
          @for (lap of laps().laps; track lap.number; let i = $index) {
            <tr
              role="row"
              class="border-t border-hairline @max-3xl:grid @max-3xl:grid-cols-3 @max-3xl:gap-x-3 @max-3xl:gap-y-2 @max-3xl:p-3 @max-3xl:first:border-t-0"
              [class.bg-pearl]="i < warmup()"
            >
              <th
                role="rowheader"
                scope="row"
                class="text-left font-bold @max-3xl:col-span-3 @3xl:px-3 @3xl:py-2"
              >
                <span class="@3xl:sr-only">Lap </span>{{ lap.number }}
                @if (i < warmup()) {
                  <span class="ml-1" [class]="mark">Riscaldamento</span>
                }
              </th>
              @for (c of columns(); track c.label) {
                <td role="cell" class="tabular-nums @3xl:px-2 @3xl:py-2 @3xl:whitespace-nowrap">
                  <span aria-hidden="true" class="block text-xs text-muted @3xl:hidden">{{
                    c.label
                  }}</span>
                  {{ c.value(lap) }}
                </td>
              }
              <td
                role="cell"
                class="@max-3xl:col-span-3 @max-3xl:empty:hidden @3xl:px-3 @3xl:py-1.5 @3xl:text-right"
              >
                @if (i === warmup() && i < laps().laps.length - 1) {
                  <button
                    type="button"
                    [class]="secondary"
                    [disabled]="busy()"
                    [attr.aria-label]="'È riscaldamento: lap ' + lap.number"
                    (click)="set(i + 1)"
                  >
                    È riscaldamento
                  </button>
                } @else if (i === warmup() - 1) {
                  <button
                    type="button"
                    [class]="secondary"
                    [disabled]="busy()"
                    [attr.aria-label]="'Togli il riscaldamento dal lap ' + lap.number"
                    (click)="set(i)"
                  >
                    Togli
                  </button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @if (failed()) {
      <p role="alert" class="mt-2 text-sm text-danger">
        Non è stato possibile salvare il riscaldamento. Riprova.
      </p>
    }
  `,
})
export class LapTable {
  private readonly api = inject(GarminService);

  readonly laps = input.required<GarminLaps>();
  readonly sport = input<Sport>();
  /** The laps with the warm-up just chosen, once saved. */
  readonly changed = output<GarminLaps>();

  protected readonly warmup = computed(() => this.laps().warmup_laps);
  protected readonly columns = computed(() => lapColumns(this.laps().laps, this.sport()));
  // Of this activity: another starts afresh
  private readonly activity = computed(() => this.laps().activity_id);
  protected readonly busy = linkedSignal({ source: this.activity, computation: () => false });
  protected readonly failed = linkedSignal({ source: this.activity, computation: () => false });

  protected readonly mark =
    'inline-block rounded-md bg-navy px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white';
  protected readonly secondary = button('secondary');

  protected async set(count: number): Promise<void> {
    const activity = this.activity();
    const current = () => this.activity() === activity;
    this.busy.set(true);
    this.failed.set(false);
    try {
      const laps = await this.api.setWarmup(activity, count);
      if (current()) {
        this.changed.emit(laps);
      }
    } catch {
      if (current()) {
        this.failed.set(true);
      }
    } finally {
      if (current()) {
        this.busy.set(false);
      }
    }
  }
}
