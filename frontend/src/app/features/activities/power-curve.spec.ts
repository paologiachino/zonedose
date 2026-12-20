import { TestBed } from '@angular/core/testing';

import { settle } from '../../../testing/settle';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { MUTED, NAVY, POWER_ZONE_RAMP } from '../../shared/charts/palette';
import { PowerCurve, powerCurveOption, powerZone, powerZoneStarts } from './power-curve';

/** Synthetic: 230 W normalized at 0.92 of the FTP, which is 250 W. */
const POWER = { normalized_w: 230, intensity_factor: 0.92 };
const CURVE = [
  { seconds: 5, watts: 600 },
  { seconds: 300, watts: 280 },
  { seconds: 3600, watts: 220 },
];

describe('power zones of an activity', () => {
  it('start at the standard shares of the FTP the activity was measured against', () => {
    expect(powerZoneStarts('cycling', POWER)).toEqual({
      ftp: 250,
      starts: [0, 138, 188, 225, 263, 300, 375],
    });
  });

  it('are unknown without an FTP, or in a sport whose zones are others', () => {
    expect(powerZoneStarts('cycling', { ...POWER, intensity_factor: null })).toBeNull();
    expect(powerZoneStarts('cycling', { ...POWER, intensity_factor: 0 })).toBeNull();
    expect(powerZoneStarts('cycling', { ...POWER, normalized_w: null })).toBeNull();
    expect(powerZoneStarts('running', POWER)).toBeNull();
  });

  it('place a power in its zone, the limits included', () => {
    const { starts } = powerZoneStarts('cycling', POWER)!;
    expect(
      [0, 137, 138, 224, 225, 299, 300, 374, 375, 900].map((w) => powerZone(w, starts)),
    ).toEqual([1, 1, 2, 3, 4, 5, 6, 6, 7, 7]);
  });
});

interface Shape {
  yAxis: { data: string[]; inverse: boolean };
  series: {
    data: { value: number; itemStyle: { color: string }; label: { formatter: string } }[];
  }[];
}

describe('powerCurveOption', () => {
  const { starts } = powerZoneStarts('cycling', POWER)!;

  it('draws a bar for each duration, the shortest on top, in the colour of its zone', () => {
    const o = powerCurveOption(CURVE, starts) as unknown as Shape;
    expect(o.yAxis.data).toEqual(['5 s', '5 min', '1 h']);
    expect(o.yAxis.inverse).toBe(true);
    const bars = o.series[0].data;
    expect(bars.map((b) => b.value)).toEqual([600, 280, 220]);
    expect(bars.map((b) => b.itemStyle.color)).toEqual([
      POWER_ZONE_RAMP[6],
      POWER_ZONE_RAMP[4],
      POWER_ZONE_RAMP[2],
    ]);
    expect(bars.map((b) => b.label.formatter)).toEqual(['600 W · Z7', '280 W · Z5', '220 W · Z3']);
  });

  it('writes the labels in the theme navy', () => {
    const o = powerCurveOption(CURVE, starts) as unknown as {
      series: { data: { label: { color: string } }[] }[];
    };
    expect(o.series[0].data.map((b) => b.label.color)).toEqual([NAVY, NAVY, NAVY]);
  });

  it('uses one colour and only the watts when the zones are unknown', () => {
    const bars = (powerCurveOption(CURVE, null) as unknown as Shape).series[0].data;
    expect(new Set(bars.map((b) => b.itemStyle.color)).size).toBe(1);
    expect(bars.map((b) => b.label.formatter)).toEqual(['600 W', '280 W', '220 W']);
  });
});

describe('PowerCurve', () => {
  async function show(sport: string, power: object): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [{ provide: ChartRenderer, useValue: new FakeChartRenderer() }],
    });
    const fixture = TestBed.createComponent(PowerCurve);
    fixture.componentRef.setInput('sport', sport);
    fixture.componentRef.setInput('power', { ...power, curve: CURVE });
    await settle(fixture);
    return fixture.nativeElement as HTMLElement;
  }
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim();

  it('says the figures to screen readers and lists the limits of the zones', async () => {
    const el = await show('cycling', POWER);
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'Miglior potenza media per durata: 5 s 600 W · Z7, 5 min 280 W · Z5, 1 h 220 W · Z3',
    );
    expect([...el.querySelectorAll('[data-testid="zones"] li')].map(text)).toEqual([
      'Z1 fino a 137 W',
      'Z2 138–187 W',
      'Z3 188–224 W',
      'Z4 225–262 W',
      'Z5 263–299 W',
      'Z6 300–374 W',
      'Z7 da 375 W',
    ]);
    expect(text(el)).toContain('FTP di questa attività (250 W)');
  });

  it('says why a ride has no zones, and nothing for other sports', async () => {
    const ride = await show('cycling', { normalized_w: 230, intensity_factor: null });
    expect(ride.querySelector('[data-testid="zones"]')).toBeNull();
    expect(text(ride)).toContain('Garmin non indica la FTP');
    TestBed.resetTestingModule();
    const run = await show('running', POWER);
    expect(run.querySelector('[data-testid="zones"]')).toBeNull();
    expect(text(run)).not.toContain('FTP');
  });

  it('sits in a white raised card with no old colours', async () => {
    const el = await show('cycling', POWER);
    const card = el.firstElementChild;
    for (const c of ['rounded-2xl', 'border-hairline', 'bg-white', 'shadow-raised']) {
      expect(card?.classList).toContain(c);
    }
    expect(el.querySelector('[data-testid="zones"]')?.classList).toContain('text-navy');
    expect(el.innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });
});

describe('powerCurveOption colours', () => {
  it('labels its axis in muted', () => {
    const o = powerCurveOption(CURVE, null) as unknown as {
      yAxis: { axisLabel: { color: string } };
    };
    expect(o.yAxis.axisLabel.color).toBe(MUTED);
  });
});
