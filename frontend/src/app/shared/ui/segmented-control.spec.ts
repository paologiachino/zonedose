import { TestBed } from '@angular/core/testing';

import { SegmentedControl } from './segmented-control';

describe('SegmentedControl', () => {
  async function render() {
    const fixture = TestBed.createComponent(SegmentedControl);
    fixture.componentRef.setInput('label', 'Periodo');
    fixture.componentRef.setInput('options', [
      { value: 7, label: '7 giorni' },
      { value: 30, label: '30 giorni' },
      { value: 90, label: '90 giorni' },
    ]);
    fixture.componentRef.setInput('selected', 7);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === text,
      ) as HTMLButtonElement;
    return { fixture, el, button };
  }

  it('is a labelled group, the chosen option coral with navy text', async () => {
    const { el, button } = await render();
    expect(el.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Periodo');
    const on = button('7 giorni');
    expect(on.getAttribute('aria-pressed')).toBe('true');
    expect(on.classList).toContain('bg-coral');
    expect(on.classList).toContain('text-navy');
    expect(button('30 giorni').getAttribute('aria-pressed')).toBe('false');
  });

  it('chooses another option, numbers included', async () => {
    const { fixture, button } = await render();
    button('30 giorni').click();
    await fixture.whenStable();
    expect(fixture.componentInstance.selected()).toBe(30);
    expect(button('30 giorni').getAttribute('aria-pressed')).toBe('true');
  });
});
