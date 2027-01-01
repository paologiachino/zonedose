import { Component, computed, input } from '@angular/core';

import { GarminActivityDetail } from '../garmin/garmin.service';
import { formatNumber, isKnownBenefit, trainingEffectLabel } from './format';

/** Garmin's training effects run from 0 to 5. */
const EFFECT_MAX = 5;

/**
 * The activity's training effect, for the navy band of the activity page: the
 * main benefit as a pill, then the aerobic and anaerobic effect with a bar
 * each, the load and VO2 max. Only what the watch recorded is shown. The label
 * names the kind of benefit, so every one has the same coral pill; with no
 * benefit, or one we do not know, the pill steps back to white 10 %.
 */
@Component({
  selector: 'app-training-effect',
  template: `
    <section
      aria-labelledby="training-effect-title"
      class="flex flex-col gap-4 rounded-2xl bg-navy-raised p-4 sm:p-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="training-effect-title" class="text-[13px] font-bold text-muted-on-navy">
          Effetto allenamento{{ whole() ? ' (attività intera)' : '' }}
        </h2>
        @if (benefit(); as b) {
          <p
            data-test="benefit"
            class="rounded-md px-2.5 py-1 text-sm font-bold"
            [class]="b.known ? 'bg-coral text-navy' : 'bg-white/10 text-white'"
          >
            <span class="sr-only">Beneficio principale: </span>{{ b.label }}
          </p>
        }
      </div>
      @if (effects().length > 0) {
        <dl class="grid grid-cols-2 gap-4">
          @for (e of effects(); track e.key) {
            <div class="flex flex-col gap-1.5">
              <dt class="text-[13px] font-bold text-muted-on-navy">{{ e.label }}</dt>
              <dd class="text-3xl font-bold tracking-tight text-white tabular-nums">
                {{ e.text }}
              </dd>
              <div aria-hidden="true" class="h-1 overflow-hidden rounded-full bg-white/12">
                <div
                  class="h-full rounded-full bg-coral"
                  [attr.data-test]="e.key + '-bar'"
                  [style.width.%]="e.width"
                ></div>
              </div>
            </div>
          }
        </dl>
      }
      @if (training().load !== null || training().vo2max !== null) {
        <p class="flex flex-wrap gap-x-6 gap-y-1 text-[15px] font-bold text-white">
          @if (training().load !== null) {
            <span
              ><span class="text-muted-on-navy">Carico</span>&ngsp;<span class="tabular-nums">{{
                number(training().load)
              }}</span></span
            >
          }
          @if (training().vo2max !== null) {
            <span
              ><span class="text-muted-on-navy">VO2 max</span>&ngsp;<span class="tabular-nums">{{
                number(training().vo2max)
              }}</span></span
            >
          }
        </p>
      }
    </section>
  `,
})
export class TrainingEffectPanel {
  readonly training = input.required<GarminActivityDetail['training']>();
  /** Says that it is of the whole activity, where the figures beside it are of a part. */
  readonly whole = input(false);

  protected readonly number = formatNumber;

  protected readonly benefit = computed(() => {
    const label = this.training().effect_label;
    if (!label) {
      return null;
    }
    return { label: trainingEffectLabel(label), known: isKnownBenefit(label) };
  });

  protected readonly effects = computed(() => {
    const t = this.training();
    return (
      [
        { key: 'aerobic', label: 'Aerobico', value: t.aerobic_effect },
        { key: 'anaerobic', label: 'Anaerobico', value: t.anaerobic_effect },
      ]
        // Only what the watch recorded: a dash with an empty bar says nothing
        .filter((e) => e.value !== null)
        .map((e) => ({
          ...e,
          // Effects read with one decimal, as on the watch
          text: formatNumber(e.value, '', 1),
          width:
            e.value === null ? 0 : (Math.min(Math.max(e.value, 0), EFFECT_MAX) / EFFECT_MAX) * 100,
        }))
    );
  });
}
