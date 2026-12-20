import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import type { ChartOption } from '../../shared/charts/chart-renderer';
import { MUTED, NAVY } from '../../shared/charts/palette';
import type { GarminActivityDetail, Sport } from '../garmin/garmin.service';
import { formatSpan, POWER_ZONE_COLOURS } from './format';

type Power = GarminActivityDetail['power'];

/** The best average power over a duration. */
interface PowerPoint {
  seconds: number;
  watts: number;
}

/** Where Garmin's standard cycling power zones start, in percent of the FTP, Z1 first. */
const ZONE_STARTS_PERCENT = [0, 55, 75, 90, 105, 120, 150];

/**
 * The first watt of each power zone of an activity, and the FTP they come from;
 * null when they cannot be known.
 *
 * Garmin does not give the limits, but it gives the FTP of that day in another
 * form: the intensity factor is the normalized power divided by it. The shares
 * are the standard ones: somebody who changed them on Garmin sees limits a
 * little off. Running has other zones, so only rides are answered.
 */
export function powerZoneStarts(
  sport: Sport,
  power: Pick<Power, 'normalized_w' | 'intensity_factor'>,
): { ftp: number; starts: number[] } | null {
  if (sport !== 'cycling' || !power.normalized_w || !power.intensity_factor) {
    return null;
  }
  const ftp = Math.round(power.normalized_w / power.intensity_factor);
  return { ftp, starts: ZONE_STARTS_PERCENT.map((percent) => Math.round((ftp * percent) / 100)) };
}

/** The zone of a power, from 1. */
export function powerZone(watts: number, starts: readonly number[]): number {
  return starts.filter((start) => watts >= start).length;
}

/** "280 W · Z5", or only the watts when the zones are unknown. */
function pointText(point: PowerPoint, starts: readonly number[] | null): string {
  const watts = `${Math.round(point.watts)} W`;
  return starts ? `${watts} · Z${powerZone(point.watts, starts)}` : watts;
}

/** A bar for each duration, the shortest on top, in the colour of the zone its power is in. */
export function powerCurveOption(
  curve: readonly PowerPoint[],
  starts: readonly number[] | null,
): ChartOption {
  return {
    animation: false,
    // Room on the right for the text after the longest bar
    grid: { left: 8, right: 88, top: 4, bottom: 4, containLabel: true },
    xAxis: { type: 'value', min: 0, max: 'dataMax', show: false },
    yAxis: {
      type: 'category',
      inverse: true,
      data: curve.map((p) => formatSpan(p.seconds)),
      axisLine: { show: false },
      axisTick: { show: false },
      // Every duration, also where the chart would skip some for space
      axisLabel: { color: MUTED, interval: 0 },
    },
    series: [
      {
        type: 'bar',
        barWidth: '65%',
        data: curve.map((p) => ({
          value: p.watts,
          itemStyle: {
            color: starts ? POWER_ZONE_COLOURS[powerZone(p.watts, starts) - 1] : NAVY,
            borderRadius: [0, 4, 4, 0],
          },
          label: {
            show: true,
            position: 'right',
            formatter: pointText(p, starts),
            color: NAVY,
          },
        })),
      },
    ],
  };
}

/**
 * The best average power of an activity over each duration, as horizontal
 * bars, with the power zone each one falls in and the limits of the zones.
 */
@Component({
  selector: 'app-power-curve',
  imports: [Chart],
  template: `
    <div class="rounded-2xl border border-hairline bg-white p-4 shadow-raised sm:p-5">
      <h3 class="mb-2 text-[15px] font-bold">{{ title }}</h3>
      <app-chart [option]="option()" [label]="label()" [height]="height()" />
      @if (zones(); as z) {
        <ul
          data-testid="zones"
          aria-label="Limiti delle zone di potenza"
          class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy"
        >
          @for (r of ranges(); track r.zone) {
            <li class="flex items-center gap-1.5">
              <span class="h-3 w-3 rounded-sm" [style.background-color]="r.colour"></span>
              <span class="font-medium">Z{{ r.zone }}</span> {{ r.text }}
            </li>
          }
        </ul>
        <p class="mt-2 text-xs text-muted">
          Zone calcolate dalla FTP di questa attività ({{ z.ftp }} W) con le percentuali standard di
          Garmin.
        </p>
      } @else if (sport() === 'cycling') {
        <p class="mt-2 text-xs text-muted">
          Garmin non indica la FTP di questa attività: le zone non si possono calcolare.
        </p>
      }
    </div>
  `,
})
export class PowerCurve {
  readonly sport = input.required<Sport>();
  readonly power = input.required<Power>();

  protected readonly title = 'Miglior potenza media per durata';
  private readonly curve = computed(() => this.power().curve ?? []);
  protected readonly zones = computed(() => powerZoneStarts(this.sport(), this.power()));
  private readonly starts = computed(() => this.zones()?.starts ?? null);

  protected readonly option = computed(() => powerCurveOption(this.curve(), this.starts()));
  /** What the bars show, for screen readers. */
  protected readonly label = computed(() => {
    const points = this.curve().map(
      (p) => `${formatSpan(p.seconds)} ${pointText(p, this.starts())}`,
    );
    return `${this.title}: ${points.join(', ')}`;
  });
  /** The bars keep the same thickness, however many durations the activity has. */
  protected readonly height = computed(() => `${this.curve().length * 1.75 + 0.5}rem`);

  protected readonly ranges = computed(() =>
    (this.starts() ?? []).map((start, i, starts) => {
      const last = (starts[i + 1] ?? 0) - 1;
      return {
        zone: i + 1,
        colour: POWER_ZONE_COLOURS[i],
        text:
          i === 0
            ? `fino a ${last} W`
            : i === starts.length - 1
              ? `da ${start} W`
              : `${start}–${last} W`,
      };
    }),
  );
}
