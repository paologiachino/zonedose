import { TestBed } from '@angular/core/testing';

import { ChipGroup, ChipOption } from './chip-group';

const OPTIONS: ChipOption[] = [
  { value: null, label: 'Tutti' },
  { value: 'cycling', label: 'Ciclismo', count: 156 },
];

describe('ChipGroup', () => {
  async function render(selected: string | null = null) {
    const fixture = TestBed.createComponent(ChipGroup);
    fixture.componentRef.setInput('label', 'Sport');
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.componentRef.setInput('selected', selected);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) =>
        b.textContent?.trim().startsWith(text),
      ) as HTMLButtonElement;
    return { fixture, el, button };
  }

  it('is a labelled group of buttons, the chosen one pressed', async () => {
    const { el, button } = await render('cycling');
    expect(el.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Sport');
    expect([...el.querySelectorAll('button')].every((b) => b.type === 'button')).toBe(true);
    expect(button('Ciclismo').getAttribute('aria-pressed')).toBe('true');
    expect(button('Tutti').getAttribute('aria-pressed')).toBe('false');
  });

  it('treats null as a real choice: "Tutti" pressed, and chosen again as null', async () => {
    const { fixture, button } = await render(null);
    expect(button('Tutti').getAttribute('aria-pressed')).toBe('true');
    button('Ciclismo').click();
    await fixture.whenStable();
    expect(fixture.componentInstance.selected()).toBe('cycling');
    button('Tutti').click();
    await fixture.whenStable();
    expect(fixture.componentInstance.selected()).toBeNull();
    expect(button('Tutti').getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a count after the label', async () => {
    const { button } = await render();
    expect(button('Ciclismo').querySelector('span')?.textContent?.trim()).toBe('156');
  });

  it('scrolls sideways on phones with room for the focus ring, and never cuts a label', async () => {
    const { el } = await render();
    const group = el.querySelector('[role=group]') as HTMLElement;
    for (const c of ['overflow-x-auto', 'max-sm:pt-1', 'sm:flex-wrap']) {
      expect(group.classList).toContain(c);
    }
    expect(el.innerHTML).not.toContain('truncate');
  });
});
