import { Component, computed, input } from '@angular/core';

import { PageSection } from '../../shared/page-section';
import { GarminActivityDetail } from '../garmin/garmin.service';
import { effectColours, formatNumber, trainingEffectLabel } from './format';

/**
 * The activity's training effect as a watch shows it after a workout: the main
 * benefit first, in colour, then the aerobic and anaerobic effect as big
 * numbers, the load and VO2 max. Only what the watch recorded is shown.
 */
@Component({
  selector: 'app-training-effect-card',
  imports: [PageSection],
  template: `
    <div class="rounded-2xl bg-navy p-5 text-white">
      <app-page-section
        key="training"
        heading="Effetto allenamento"
        headingClass="text-sm font-semibold tracking-widest uppercase"
        ><ng-template
          ><div class="flex flex-col items-center gap-3 text-center">
            @if (benefit(); as b) {
              <p
                data-test="benefit"
                class="w-full max-w-sm rounded-md px-3 py-1.5 text-lg font-semibold tracking-wide uppercase"
                [style.background-color]="b.colours.background"
                [style.color]="b.colours.text"
              >
                <span class="sr-only">Beneficio principale: </span>{{ b.label }}
              </p>
            }
            <dl class="grid w-full max-w-sm grid-cols-2 gap-2">
              <div>
                <dt class="text-xs font-semibold tracking-widest uppercase opacity-80">Aerobico</dt>
                <dd class="text-4xl font-semibold tabular-nums">
                  {{ effect(training().aerobic_effect) }}
                </dd>
              </div>
              <div>
                <dt class="text-xs font-semibold tracking-widest uppercase opacity-80">
                  Anaerobico
                </dt>
                <dd class="text-4xl font-semibold tabular-nums">
                  {{ effect(training().anaerobic_effect) }}
                </dd>
              </div>
            </dl>
            @if (training().load !== null) {
              <p class="text-lg font-semibold tracking-wide uppercase">
                Carico <span class="tabular-nums">{{ number(training().load) }}</span>
              </p>
            }
            @if (training().vo2max !== null) {
              <p class="border-t border-white/20 pt-2 text-xs tracking-widest uppercase opacity-80">
                VO2 max <span class="tabular-nums">{{ number(training().vo2max) }}</span>
              </p>
            }
          </div></ng-template
        ></app-page-section
      >
    </div>
  `,
})
export class TrainingEffectCard {
  readonly training = input.required<GarminActivityDetail['training']>();

  protected readonly number = formatNumber;

  protected readonly benefit = computed(() => {
    const label = this.training().effect_label;
    return label ? { label: trainingEffectLabel(label), colours: effectColours(label) } : null;
  });

  /** Effects read with one decimal, as on the watch. */
  protected effect(value: number | null): string {
    return formatNumber(value, '', 1);
  }
}
