import { ComponentFixture, TestBed } from '@angular/core/testing';

import { laps } from '../../../testing/laps';
import { settle } from '../../../testing/settle';
import { GarminLaps, GarminService } from '../garmin/garmin.service';
import { LapTable } from './lap-table';

describe('LapTable', () => {
  let fixture: ComponentFixture<LapTable>;
  let asked: [number, number][];
  let answer: (count: number) => Promise<GarminLaps>;

  beforeEach(() => {
    asked = [];
    answer = async (count) => laps(3, { warmup_laps: count });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: GarminService,
          useValue: {
            setWarmup: (id: number, count: number) => (asked.push([id, count]), answer(count)),
          },
        },
      ],
    });
  });

  async function open(given: GarminLaps): Promise<void> {
    fixture = TestBed.createComponent(LapTable);
    fixture.componentRef.setInput('laps', given);
    fixture.componentRef.setInput('sport', 'cycling');
    fixture.componentInstance.changed.subscribe((l) => fixture.componentRef.setInput('laps', l));
    await settle(fixture);
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () =>
    [...el().querySelectorAll('tbody tr')].map((r) => r.textContent!.replace(/\s+/g, ' ').trim());
  const buttons = () =>
    [...el().querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
  async function press(label: string): Promise<void> {
    el().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await settle(fixture);
  }

  it('has a row for each lap, and offers the first as warm-up', async () => {
    await open(laps(3));
    expect(rows()).toHaveLength(3);
    expect(rows()[1]).toContain('Lap 2');
    expect(rows()[1]).toContain('1:40');
    expect(rows()[1]).toContain('120 bpm');
    expect(el().textContent).not.toContain('Potenza');
    expect(buttons()).toEqual(['È riscaldamento: lap 1']);
  });

  it('takes laps from the start one after the other, never the last', async () => {
    await open(laps(3));
    await press('È riscaldamento: lap 1');
    expect(rows()[0]).toContain('Riscaldamento');
    expect(buttons()).toEqual(['Togli il riscaldamento dal lap 1', 'È riscaldamento: lap 2']);
    await press('È riscaldamento: lap 2');
    expect(buttons()).toEqual(['Togli il riscaldamento dal lap 2']);
    await press('Togli il riscaldamento dal lap 2');
    expect(asked).toEqual([
      [5, 1],
      [5, 2],
      [5, 1],
    ]);
  });

  it('says when it is not saved, and leaves the mark as it was', async () => {
    await open(laps(2));
    answer = () => Promise.reject(new Error('refused'));
    await press('È riscaldamento: lap 1');
    expect(el().querySelector('[role=alert]')!.textContent).toContain('Riprova');
    expect(rows()[0]).not.toContain('Riscaldamento');
    expect(el().querySelector('button')!.disabled).toBe(false);
  });
});
