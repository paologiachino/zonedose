import { Component, computed, inject, input } from '@angular/core';

import { LINK } from '../../shared/ui/ui-classes';
import { ConditionsStore } from './conditions.store';
import { StationRefresh } from './station-refresh';

/** What one station measured, for its popover on the map. */
@Component({
  selector: 'app-station-popover',
  imports: [StationRefresh],
  template: `
    @if (report(); as s) {
      <div class="flex flex-col gap-2">
        <div>
          <p id="popover-station" class="pr-8 text-base leading-tight font-bold wrap-break-word">
            {{ s.name }}
          </p>
          @for (line of s.near; track line) {
            <p class="text-xs text-muted">{{ line }}</p>
          }
          @if (s.measured) {
            <p class="text-xs text-muted">Misurato {{ s.measured }}</p>
          }
          @if (site(); as url) {
            <p class="mt-1 text-sm">
              <a
                [href]="url + 'stazioni/' + s.id"
                target="_blank"
                rel="noopener"
                aria-describedby="popover-station"
                [class]="link"
                >Dettagli su Meteo VdA</a
              >
            </p>
          }
        </div>
        <dl class="divide-y divide-hairline border-y border-hairline">
          @for (row of s.rows; track row.kind) {
            <div class="flex items-baseline justify-between gap-3 py-1.5">
              <dt class="text-muted">{{ row.label }}</dt>
              <dd class="text-right font-bold tabular-nums">
                <span class="whitespace-nowrap">{{ row.value }}</span>
                @if (row.note) {
                  <span class="block text-xs font-normal text-muted">{{ row.note }}</span>
                }
              </dd>
            </div>
          }
        </dl>
        <app-station-refresh [station]="s.id" [at]="'map-' + s.id" describedBy="popover-station" />
        @if (source(); as from) {
          <p class="text-xs text-muted">
            Dati non validati:
            <a [href]="from.url" target="_blank" rel="noopener" [class]="link">{{ from.name }}</a>,
            {{ from.licence }}
          </p>
        }
      </div>
    }
  `,
})
export class StationPopover {
  readonly station = input.required<number | null>();

  private readonly store = inject(ConditionsStore);
  protected readonly link = LINK;
  /** The website with a page for each station. */
  protected readonly site = computed(() => this.store.about()?.site_url);
  /** Whose data they are: the licence asks to say it. */
  protected readonly source = computed(() => this.store.about()?.source);
  protected readonly report = computed(() =>
    this.store.onMap().find((s) => s.id === this.station()),
  );
}
