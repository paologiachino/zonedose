import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Card } from './card';

@Component({
  imports: [Card],
  template: `
    <app-card id="titled" heading="Altri dati"><p>Dentro</p></app-card>
    <app-card id="plain"><p>Solo</p></app-card>
  `,
})
class Host {}

describe('Card', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('is a raised white card with a hairline border', async () => {
    const card = (await render()).querySelector('#titled') as HTMLElement;
    for (const c of ['rounded-2xl', 'bg-white', 'shadow-raised', 'border-hairline']) {
      expect(card.classList).toContain(c);
    }
    expect(card.textContent).toContain('Dentro');
  });

  it('has an h3 only when given a heading', async () => {
    const el = await render();
    expect(el.querySelector('#titled h3')?.textContent?.trim()).toBe('Altri dati');
    expect(el.querySelector('#plain h3')).toBeNull();
  });
});
