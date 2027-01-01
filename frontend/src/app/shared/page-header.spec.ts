import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PageHeader } from './page-header';

@Component({
  imports: [PageHeader],
  template: `
    <app-page-header [trail]="['Allenamento', 'Dashboard']" heading="Buongiorno" subtitle="Sotto">
      <button class="act">Azione</button>
    </app-page-header>
  `,
})
class Host {}

describe('PageHeader', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows trail, heading and subtitle', async () => {
    const el = await render();
    const nav = el.querySelector('nav') as HTMLElement;
    expect(nav.getAttribute('aria-label')).toBe('Percorso');
    expect(nav.textContent).toMatch(/Allenamento\s*\/\s*Dashboard/);
    expect(nav.querySelector('[aria-current=page]')?.textContent?.trim()).toBe('Dashboard');
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Buongiorno');
    expect(el.textContent).toContain('Sotto');
  });

  it('projects actions', async () => {
    const el = await render();
    expect(el.querySelector('app-page-header .act')?.textContent).toBe('Azione');
  });

  it('lets the actions wrap on a narrow screen', async () => {
    const el = await render();
    const actions = el.querySelector('app-page-header .act')!.parentElement!;
    expect(actions.classList).toContain('flex-wrap');
  });

  it('writes in white on the navy band', async () => {
    const fixture = TestBed.createComponent(PageHeader);
    fixture.componentRef.setInput('trail', ['Allenamento', 'Dashboard']);
    fixture.componentRef.setInput('heading', 'Buongiorno');
    fixture.componentRef.setInput('subtitle', 'Sotto');
    fixture.componentRef.setInput('tone', 'dark');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.classList).toContain('text-white');
    expect(el.querySelector('nav')?.classList).toContain('text-muted-on-navy');
    expect(el.querySelector('[aria-current=page]')?.classList).toContain('text-white');
  });

  it('lines the title and the actions up at the bottom by default', async () => {
    const el = await render();
    expect(el.querySelector('app-page-header > div')?.classList).toContain('items-end');
  });
});
