import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PageBand } from './page-band';

@Component({
  imports: [PageBand],
  template: `
    <app-page-band [trail]="['Allenamento', 'Attività', 'Giro']" heading="Giro" subtitle="Sotto">
      <button bandActions class="act">Confronta</button>
      <p class="body">Contenuto</p>
    </app-page-band>
  `,
})
class Host {}

describe('PageBand', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('is a navy band with white text, rounded and shadowed', async () => {
    const band = (await render()).querySelector('app-page-band') as HTMLElement;
    for (const c of [
      'bg-navy',
      'text-white',
      'rounded-band-sm',
      'md:rounded-band',
      'shadow-band',
    ]) {
      expect(band.classList).toContain(c);
    }
  });

  it('shows the trail and the heading in white', async () => {
    const el = await render();
    const h1 = el.querySelector('h1') as HTMLElement;
    expect(h1.textContent?.trim()).toBe('Giro');
    expect(h1.classList).toContain('text-white');
    expect(el.querySelector('[aria-current=page]')?.textContent?.trim()).toBe('Giro');
    expect(el.textContent).toContain('Sotto');
  });

  it('puts the actions in the header row and the rest under it', async () => {
    const el = await render();
    const header = el.querySelector('app-page-header') as HTMLElement;
    expect(header.querySelector('.act')).not.toBeNull();
    expect(header.querySelector('.body')).toBeNull();
    const body = el.querySelector('.body') as HTMLElement;
    expect(header.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the title at the top when an action grows taller, like an open panel', async () => {
    const el = await render();
    const row = el.querySelector('app-page-header > div')!;
    expect(row.classList).toContain('items-start');
    expect(row.classList).not.toContain('items-end');
  });
});
