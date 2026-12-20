import { Component } from '@angular/core';

import { HR_ZONE_RAMP } from '../../shared/charts/palette';

/** Share of time in each heart rate zone of the sample activity, Z1 first. */
const ZONE_SHARES = [12, 38, 30, 15, 5];

/**
 * Landing page card: one sample activity, with the numbers 1-4 of the feature list
 * next to it on the parts each feature produces. Static sample data, labelled as such.
 * The zones use the same colours as the activity charts.
 */
@Component({
  selector: 'app-activity-preview',
  host: { class: 'block' },
  template: `
    <article
      aria-label="Esempio di attività con dati di esempio"
      class="overflow-hidden rounded-2xl bg-paper text-navy shadow-[0_30px_70px_rgba(21,27,44,0.18)]"
    >
      <header
        class="flex flex-wrap items-start justify-between gap-3 border-b border-line px-6 py-5"
      >
        <div>
          <h3 class="text-lg font-bold">Colle del Gran San Bernardo</h3>
          <p class="text-sm font-semibold text-muted">Sabato · Ciclismo · dati di esempio</p>
          <p class="mt-1.5 flex items-center gap-1.5 text-[13px] font-bold text-muted">
            <span data-badge aria-hidden="true" [class]="badge">1</span>
            Sincronizzata da Garmin · 2 ore fa
          </p>
        </div>
        <p class="flex items-center gap-2">
          <span data-badge aria-hidden="true" [class]="badge">3</span>
          <span class="rounded-xl bg-coral px-2.5 py-1 text-[13px] font-bold text-navy">
            Training Effect 3,8
          </span>
        </p>
      </header>

      <div class="flex flex-col gap-4 px-6 pt-5 pb-6">
        <p class="flex items-center gap-2 text-[15px] font-bold">
          <span data-badge aria-hidden="true" [class]="badge">4</span>
          Traccia e profilo
        </p>
        <svg viewBox="0 0 480 130" class="h-auto w-full" aria-hidden="true">
          <path
            d="M0 124 L0 104 C40 102 60 90 100 86 S160 60 200 56 260 34 300 24 360 16 380 28 420 52 440 78 L480 94 L480 124 Z"
            class="fill-coral/15"
          />
          <path
            d="M0 104 C40 102 60 90 100 86 S160 60 200 56 260 34 300 24 360 16 380 28 420 52 440 78 L480 94"
            fill="none"
            class="stroke-coral"
            stroke-width="3"
            stroke-linecap="round"
          />
          <circle cx="360" cy="16" r="5" class="fill-navy" />
        </svg>

        <dl class="grid grid-cols-3 gap-3">
          @for (metric of metrics; track metric.label) {
            <div class="rounded-2xl bg-pearl px-3 py-3 sm:px-3.5">
              <dt class="text-[13px] font-bold text-muted">{{ metric.label }}</dt>
              <dd class="text-lg font-bold whitespace-nowrap sm:text-2xl">
                {{ metric.value }}
              </dd>
            </div>
          }
        </dl>

        <div class="flex flex-col gap-2">
          <p class="flex items-center gap-2 text-[15px] font-bold">
            <span data-badge aria-hidden="true" [class]="badge">2</span>
            Tempo nelle zone cardio
          </p>
          <!-- White gaps keep neighbouring navy shades apart -->
          <div class="flex h-5 gap-0.5 overflow-hidden rounded-md">
            @for (zone of zones; track zone.name) {
              <span
                data-zone
                [style.background-color]="zone.colour"
                [style.flex-grow]="zone.share"
              ></span>
            }
          </div>
          <!-- Z5 is too narrow for a label under it: a swatch ties each label to its shade -->
          <p
            class="flex flex-wrap justify-between gap-x-3 gap-y-1 text-[13px] font-bold text-muted"
          >
            @for (zone of zones; track zone.name) {
              <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  data-zone-swatch
                  aria-hidden="true"
                  class="h-2.5 w-2.5 rounded-sm"
                  [style.background-color]="zone.colour"
                ></span>
                {{ zone.name }} {{ zone.share }}%
              </span>
            }
          </p>
        </div>
      </div>
    </article>
  `,
})
export class ActivityPreview {
  /** Navy number circle, matching the numbered feature list. */
  protected readonly badge =
    'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-[13px] font-bold text-white';

  protected readonly metrics = [
    { label: 'Distanza', value: '64 km' },
    { label: 'Dislivello', value: '1.280 m' },
    { label: 'Potenza media', value: '212 W' },
  ];

  protected readonly zones = ZONE_SHARES.map((share, i) => ({
    name: `Z${i + 1}`,
    share,
    colour: HR_ZONE_RAMP[i],
  }));
}
