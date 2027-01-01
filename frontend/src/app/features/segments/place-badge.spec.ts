import { TestBed } from '@angular/core/testing';

import { PlaceBadge, placeClasses } from './place-badge';

describe('PlaceBadge', () => {
  async function render(rank: number): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(PlaceBadge);
    fixture.componentRef.setInput('rank', rank);
    fixture.componentRef.setInput('of', 12);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('says the place in full to screen readers', async () => {
    const el = await render(10);
    expect(el.querySelector('[aria-hidden]')?.textContent?.trim()).toBe('10º');
    expect(el.querySelector('.sr-only')?.textContent).toBe('posto 10 di 12');
  });

  it('has a medal for the first three places only', async () => {
    const medals = [];
    for (const rank of [1, 2, 3, 4]) {
      medals.push((await render(rank)).querySelector('[data-medal]')?.getAttribute('data-medal'));
    }
    expect(medals).toEqual(['gold', 'silver', 'bronze', undefined]);
  });

  it('first place coral with navy text, the others pearl', async () => {
    expect(placeClasses(1)).toContain('bg-coral');
    expect(placeClasses(1)).toContain('text-navy');
    for (const rank of [2, 7]) {
      expect(placeClasses(rank)).toContain('bg-pearl');
      expect(placeClasses(rank)).not.toContain('bg-coral');
    }
    const el = await render(3);
    expect(el.innerHTML).toContain('bg-pearl');
    expect(el.innerHTML).not.toMatch(/amber-|orange-|slate-/);
  });
});
