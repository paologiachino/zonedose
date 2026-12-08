import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { GarminActivityDetail } from '../garmin/garmin.service';
import { TrainingEffectCard } from './training-effect-card';

type Training = GarminActivityDetail['training'];

function render(training: Training): HTMLElement {
  const fixture = TestBed.createComponent(TrainingEffectCard);
  fixture.componentRef.setInput('training', training);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('TrainingEffectCard', () => {
  it('shows the benefit in its colour, both effects, load and VO2 max', () => {
    const el = render({
      aerobic_effect: 4.5,
      anaerobic_effect: 1.2,
      effect_label: 'TEMPO',
      load: 120,
      vo2max: 52,
    });
    expect(el.querySelector('h2')?.textContent).toContain('Effetto allenamento');
    const pill = el.querySelector('[data-test="benefit"]') as HTMLElement;
    // The label is there for screen readers, hidden on screen
    expect(pill.querySelector('.sr-only')?.textContent).toContain('Beneficio principale');
    expect(pill.textContent?.replace(/\s+/g, ' ').trim()).toBe('Beneficio principale: Tempo');
    expect(pill.style.backgroundColor).toBe('rgb(224, 160, 48)');
    const text = el.textContent ?? '';
    expect(text).toMatch(/Aerobico\s*4,5/);
    expect(text).toMatch(/Anaerobico\s*1,2/);
    expect(text).toMatch(/Carico\s*120/);
    expect(text).toMatch(/VO2 max\s*52/);
  });

  it('leaves out what the watch did not record', () => {
    const el = render({
      aerobic_effect: 3,
      anaerobic_effect: null,
      effect_label: null,
      load: null,
      vo2max: null,
    });
    expect(el.querySelector('[data-test="benefit"]')).toBeNull();
    const text = el.textContent ?? '';
    expect(text).toMatch(/Aerobico\s*3,0/);
    expect(text).toMatch(/Anaerobico\s*—/);
    expect(text).not.toContain('Carico');
    expect(text).not.toContain('VO2 max');
  });
});
