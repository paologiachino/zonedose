import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import { CORAL, NAVY, withAlpha } from '../../shared/charts/palette';
import type { GarminCurve, GarminCurveName } from '../garmin/garmin.service';
import { eventLabel, METRICS } from './metrics';

/** The day's figures drawn together with its readings. */
export interface CurveReference {
  /** The balanced range of the HRV. */
  low: number | null;
  high: number | null;
  /** The resting heart rate. */
  resting: number | null;
}

const DAY_MS = 24 * 3600 * 1000;

/** Events wide enough to be read under the line; the others are in the list. */
const SHADED = new Set(['SLEEP', 'NAP', 'ACTIVITY']);

/**
 * Readings come with the watch's clock and no offset. They are drawn as if
 * they were UTC, so no browser moves them to its own time zone.
 */
function instant(time: string): number {
  return Date.parse(`${time}Z`);
}

function clockAt(time: number): string {
  return new Date(time).toISOString().slice(11, 16);
}

function unitOf(name: GarminCurveName): string {
  const unit = METRICS.find((m) => m.curve === name)?.unit;
  return unit ? ` ${unit}` : '';
}

function valueAxis(
  name: GarminCurveName,
  values: readonly number[],
  reference: CurveReference,
): { min: number; max: number } {
  if (name === 'body-battery') {
    return { min: 0, max: 100 };
  }
  const marks = name === 'hrv' ? [reference.low, reference.high] : [reference.resting];
  const all = [...values, ...marks.filter((m): m is number => m !== null)];
  if (all.length === 0) {
    return { min: 0, max: 100 };
  }
  return {
    min: Math.max(0, Math.floor((Math.min(...all) - 2) / 10) * 10),
    max: Math.ceil((Math.max(...all) + 2) / 10) * 10,
  };
}

/**
 * The readings within a day: a coral line, broken where the watch read
 * nothing. Behind it the balanced range (HRV) or sleep and activities (Body
 * Battery); the resting heart rate is dashed.
 */
export function curveOption(
  name: GarminCurveName,
  curve: GarminCurve,
  reference: CurveReference,
): ChartOption {
  const points = curve.times.map((t, i) => [instant(t), curve.values[i] ?? null] as const);
  const present = points.map((p) => p[1]).filter((v): v is number => v !== null);
  const midnight = instant(`${curve.date}T00:00:00`);
  const events = curve.events.map((e) => ({
    type: e.type,
    from: instant(e.start),
    to: instant(e.start) + e.duration_s * 1000,
  }));
  const shaded = events.filter((e) => SHADED.has(e.type));
  const band =
    name === 'hrv' && reference.low !== null && reference.high !== null
      ? [[{ yAxis: reference.low }, { yAxis: reference.high }]]
      : shaded.map((e) => [{ xAxis: e.from }, { xAxis: e.to }]);
  const resting = name === 'heart-rate' ? reference.resting : null;
  return {
    animation: false,
    useUTC: true,
    grid: { left: 40, right: 16, top: 12, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const [point] = params as { value: [number, number | null] }[];
        if (!point) {
          return '';
        }
        const [time, value] = point.value;
        const during = shaded.find((e) => time >= e.from && time <= e.to);
        const text = value === null ? '—' : `${value}${unitOf(name)}`;
        return `${clockAt(time)}: ${text}${during ? ` · ${eventLabel(during.type)}` : ''}`;
      },
    },
    xAxis: {
      type: 'time',
      // A day is drawn whole, also while it is not over; a night as long as it was
      ...(name === 'hrv'
        ? {}
        : {
            min: Math.min(midnight, points[0]?.[0] ?? midnight),
            max: Math.max(midnight + DAY_MS, points.at(-1)?.[0] ?? 0),
          }),
      axisLabel: {
        formatter: (v: number) => clockAt(v),
        color: withAlpha(NAVY, 0.6),
        hideOverlap: true,
      },
      axisLine: { onZero: false, lineStyle: { color: withAlpha(NAVY, 0.2) } },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      ...valueAxis(name, present, reference),
      axisLabel: { color: withAlpha(NAVY, 0.6) },
      splitLine: { lineStyle: { color: withAlpha(NAVY, 0.06) } },
    },
    series: [
      {
        type: 'line',
        data: points.map((p) => [...p]),
        connectNulls: false,
        // Hundreds of readings need no dots; a single one would not be seen without
        showSymbol: present.length === 1,
        symbol: 'circle',
        symbolSize: 6,
        lineStyle: { color: CORAL, width: 2 },
        itemStyle: { color: CORAL },
        ...(band.length > 0
          ? { markArea: { silent: true, itemStyle: { color: withAlpha(NAVY, 0.07) }, data: band } }
          : {}),
        ...(resting !== null
          ? {
              markLine: {
                silent: true,
                symbol: 'none',
                label: { show: false },
                lineStyle: { type: 'dashed', color: withAlpha(NAVY, 0.5), width: 1 },
                data: [{ yAxis: resting }],
              },
            }
          : {}),
      },
    ],
  };
}

/** The readings within a day, with a line saying what is drawn behind them. */
@Component({
  selector: 'app-day-curve',
  imports: [Chart],
  template: `
    <app-chart [option]="option()" [label]="label()" height="16rem" />
    @if (caption(); as text) {
      <p class="mt-2 text-xs text-navy/60">{{ text }}</p>
    }
  `,
})
export class DayCurve {
  readonly name = input.required<GarminCurveName>();
  readonly curve = input.required<GarminCurve>();
  readonly reference = input.required<CurveReference>();

  protected readonly option = computed(() =>
    curveOption(this.name(), this.curve(), this.reference()),
  );

  protected readonly label = computed(() => {
    const values = this.curve().values.filter((v): v is number => v !== null);
    const title = METRICS.find((m) => m.curve === this.name())?.curveTitle;
    return `${title}: da ${Math.min(...values)} a ${Math.max(...values)}${unitOf(this.name())}`;
  });

  protected readonly caption = computed(() => {
    const { low, high, resting } = this.reference();
    switch (this.name()) {
      case 'hrv':
        return low !== null && high !== null
          ? `Fascia grigia: il tuo intervallo equilibrato, ${low}–${high} ms`
          : null;
      case 'body-battery':
        return this.curve().events.some((e) => SHADED.has(e.type))
          ? 'Fasce grigie: sonno e attività'
          : null;
      case 'heart-rate':
        return resting !== null ? `Linea tratteggiata: battito a riposo, ${resting} bpm` : null;
    }
  });
}
