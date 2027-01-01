import { TestBed } from '@angular/core/testing';

import { FigureList } from './figure-list';

describe('FigureList', () => {
  async function render(inputs: Record<string, unknown>): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(FigureList);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists label and value rows in a card, two columns from small screens', async () => {
    const el = await render({
      heading: 'Altri dati',
      figures: [
        { label: 'Calorie', value: '640 kcal' },
        { label: 'Tempo in movimento', value: '48:12' },
      ],
    });
    expect(el.querySelector('app-card h3')?.textContent?.trim()).toBe('Altri dati');
    expect([...el.querySelectorAll('dt')].map((d) => d.textContent?.trim())).toEqual([
      'Calorie',
      'Tempo in movimento',
    ]);
    expect([...el.querySelectorAll('dd')].map((d) => d.textContent?.trim())).toEqual([
      '640 kcal',
      '48:12',
    ]);
    expect(el.querySelector('dl')?.classList).toContain('sm:grid-cols-2');
    expect(el.querySelector('dt')?.classList).toContain('text-muted');
    expect(el.innerHTML).not.toContain('truncate');
  });

  it('has no heading when given none', async () => {
    const el = await render({ figures: [{ label: 'Calorie', value: '640 kcal' }] });
    expect(el.querySelector('h3')).toBeNull();
  });

  it('draws nothing without figures', async () => {
    const el = await render({ heading: 'Altri dati', figures: [] });
    expect(el.children.length).toBe(0);
  });
});
