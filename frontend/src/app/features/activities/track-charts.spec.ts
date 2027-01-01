import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../testing/settle';
import { syntheticTrack } from '../../../testing/track';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { trackCharts } from './format';
import { TrackCharts } from './track-charts';

describe('TrackCharts', () => {
  let fake: FakeChartRenderer;
  let fixture: ComponentFixture<TrackCharts>;

  beforeEach(() => {
    localStorage.clear();
    fake = new FakeChartRenderer();
    TestBed.configureTestingModule({ providers: [{ provide: ChartRenderer, useValue: fake }] });
  });
  afterEach(() => localStorage.clear());

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
  const captions = () => [...el().querySelectorAll('figcaption span:first-child')].map(text);
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find(
      (b) => text(b) === label || b.getAttribute('aria-label') === label,
    );
  async function press(label: string): Promise<void> {
    button(label)!.click();
    await settle(fixture);
  }

  /** Heart rate, speed, power and cadence, or only those kept. */
  async function show(keep: string[] = ['heart_rate', 'speed', 'power', 'cadence']): Promise<void> {
    const track = syntheticTrack();
    const values = track.seconds.map((_, i) => 100 + (i % 7));
    const all = trackCharts(
      { ...track, heart_rate: values, speed_mps: values, power_w: values, cadence_rpm: values },
      'cycling',
    );
    fixture = TestBed.createComponent(TrackCharts);
    fixture.componentRef.setInput('charts', {
      ...all,
      series: all.series.filter((s) => keep.includes(s.key)),
      xRange: { min: 0, max: all.axis.values.at(-1)! },
    });
    fixture.componentRef.setInput('group', 'g');
    await settle(fixture);
  }

  it('shows all the charts, and one at a time after the switch', async () => {
    await show();
    expect(captions()).toEqual(['Frequenza cardiaca', 'Velocità', 'Potenza', 'Cadenza']);
    expect(button('Grafico singolo')!.querySelector('svg')).not.toBeNull();
    expect(button('Potenza')).toBeUndefined();

    await press('Grafico singolo');
    expect(captions()).toEqual(['Frequenza cardiaca']);
    expect(button('Frequenza cardiaca')!.getAttribute('aria-pressed')).toBe('true');
    expect(button('Tutti i grafici')!.querySelector('svg')).not.toBeNull();

    await press('Tutti i grafici');
    expect(captions()).toHaveLength(4);
    expect(fake.live).toBe(4);
  });

  it('goes to a chart by name, or to the next and the previous, round and round', async () => {
    await show();
    await press('Grafico singolo');
    await press('Potenza');
    expect(captions()).toEqual(['Potenza']);
    await press('Grafico successivo');
    expect(captions()).toEqual(['Cadenza']);
    await press('Grafico successivo');
    expect(captions()).toEqual(['Frequenza cardiaca']);
    await press('Grafico precedente');
    expect(captions()).toEqual(['Cadenza']);
  });

  it('opens the next activity as the last one was left', async () => {
    await show();
    await press('Grafico singolo');
    await press('Potenza');
    fixture.destroy();
    await show();
    expect(captions()).toEqual(['Potenza']);
    fixture.destroy();
    // No power meter this time: the first chart there is
    await show(['heart_rate', 'speed']);
    expect(captions()).toEqual(['Frequenza cardiaca']);
  });

  it('switches charts with the shared chips and secondary buttons', async () => {
    await show();
    await press('Grafico singolo');
    const chips = [...el().querySelectorAll('[role=group][aria-label=Grafico] button')];
    const on = chips.find((b) => b.getAttribute('aria-pressed') === 'true')!;
    expect(on.classList).toContain('bg-navy');
    expect(on.classList).toContain('text-white');
    expect(chips.find((b) => b !== on)!.classList).toContain('border-line');
    expect(button('Grafico precedente')!.classList).toContain('border-line');
    expect(button('Tutti i grafici')!.classList).toContain('border-line');
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });

  it('has nothing to switch with a single chart', async () => {
    await show(['heart_rate']);
    expect(captions()).toEqual(['Frequenza cardiaca']);
    expect(el().querySelector('button')).toBeNull();
  });

  it('points at a point of the track on one chart: the linked ones follow', async () => {
    await show();
    fixture.componentRef.setInput('pointer', 0);
    await settle(fixture);
    expect(fake.pointers).toEqual([0]);
  });
});
