import { TestBed } from '@angular/core/testing';

import { Logo } from './logo';

describe('Logo', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Logo);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the coral mark and the wordmark', async () => {
    const el = await render();
    const svg = el.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList).toContain('text-coral');
    expect(el.textContent?.trim()).toBe('Zonedose');
  });

  it('draws the wordmark in the logo font', async () => {
    const word = (await render()).querySelector('span');
    expect(word?.textContent).toBe('Zonedose');
    expect(word?.classList).toContain('font-logo');
  });
});
