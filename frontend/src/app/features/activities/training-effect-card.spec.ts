import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { GarminActivityDetail } from '../garmin/garmin.service';
import { TrainingEffectPanel } from './training-effect-card';

type Training = GarminActivityDetail['training'];

const FULL: Training = {
  aerobic_effect: 4.5,
  anaerobic_effect: 1.2,
  effect_label: 'TEMPO',
  load: 120,
  vo2max: 52,
};

function render(training: Training): HTMLElement {
  const fixture = TestBed.createComponent(TrainingEffectPanel);
  fixture.componentRef.setInput('training', training);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const pill = (el: HTMLElement) => el.querySelector('[data-test="benefit"]') as HTMLElement;

describe('TrainingEffectPanel', () => {
  it('shows the benefit, both effects, load and VO2 max', () => {
    const el = render(FULL);
    expect(el.querySelector('h2')?.textContent).toContain('Effetto allenamento');
    // The label is there for screen readers, hidden on screen
    expect(pill(el).querySelector('.sr-only')?.textContent).toContain('Beneficio principale');
    expect(pill(el).textContent?.replace(/\s+/g, ' ').trim()).toBe('Beneficio principale: Tempo');
    const text = el.textContent ?? '';
    expect(text).toMatch(/Aerobico\s*4,5/);
    expect(text).toMatch(/Anaerobico\s*1,2/);
    expect(text).toMatch(/Carico\s*120/);
    expect(text).toMatch(/VO2 max\s*52/);
  });

  it('shows the benefit as a coral pill with navy text, whatever the benefit', () => {
    for (const label of ['TEMPO', 'VO2MAX', 'RECOVERY']) {
      const p = pill(render({ ...FULL, effect_label: label }));
      expect(p.classList).toContain('bg-coral');
      expect(p.classList).toContain('text-navy');
      expect(p.classList).not.toContain('text-white');
      expect(p.getAttribute('style') ?? '').toBe('');
    }
  });

  it('draws no benefit and unknown labels in white 10 %', () => {
    for (const label of ['NO_BENEFIT', 'SOMETHING_NEW']) {
      const p = pill(render({ ...FULL, effect_label: label }));
      expect(p.classList).toContain('bg-white/10');
      expect(p.classList).toContain('text-white');
      expect(p.classList).not.toContain('bg-coral');
    }
  });

  it('shows aerobic and anaerobic with a coral bar on a white 12 % track', () => {
    const el = render({ ...FULL, aerobic_effect: 3.2, anaerobic_effect: null });
    const aerobic = el.querySelector('[data-test="aerobic-bar"]') as HTMLElement;
    expect(aerobic.style.width).toBe('64%');
    expect(aerobic.classList).toContain('bg-coral');
    expect(aerobic.parentElement?.classList).toContain('bg-white/12');
    expect(aerobic.parentElement?.getAttribute('aria-hidden')).toBe('true');
    // Not recorded: no figure and no empty bar
    expect(el.querySelector('[data-test="anaerobic-bar"]')).toBeNull();
    // Above 5 the bar stops full
    const high = render({ ...FULL, aerobic_effect: 6 });
    expect((high.querySelector('[data-test="aerobic-bar"]') as HTMLElement).style.width).toBe(
      '100%',
    );
  });

  it('leaves out what the watch did not record', () => {
    const el = render({ ...FULL, effect_label: null, load: null, vo2max: null });
    expect(el.querySelector('[data-test="benefit"]')).toBeNull();
    const text = el.textContent ?? '';
    expect(text).not.toContain('Carico');
    expect(text).not.toContain('VO2 max');
  });

  it('is not a collapsible section and has no old colours', () => {
    const el = render(FULL);
    expect(el.querySelector('app-page-section')).toBeNull();
    expect(el.querySelector('button[aria-expanded]')).toBeNull();
    expect(el.innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });

  it('draws no aerobic or anaerobic figure the watch did not record', () => {
    const el = render({
      aerobic_effect: null,
      anaerobic_effect: null,
      effect_label: 'NO_BENEFIT',
      load: 50,
      vo2max: null,
    });
    expect(el.querySelector('[data-test="aerobic-bar"]')).toBeNull();
    expect(el.textContent).not.toContain('Aerobico');
    expect(el.textContent).not.toContain('—');
    expect(el.textContent).toContain('50');
  });

  it('draws only the effect it has', () => {
    const el = render({ ...FULL, anaerobic_effect: null });
    expect(el.textContent).toContain('Aerobico');
    expect(el.textContent).not.toContain('Anaerobico');
    expect(el.textContent).not.toContain('—');
  });
});
