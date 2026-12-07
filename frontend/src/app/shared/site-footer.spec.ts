import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { SiteFooter } from './site-footer';

@Component({
  imports: [SiteFooter],
  template: `<app-site-footer><span class="note">Nota</span></app-site-footer>`,
})
class HostWithNote {}

describe('SiteFooter', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(SiteFooter);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => vi.useRealTimers());

  it('links AdoonDev in a new tab', async () => {
    const a = (await render()).querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://adoon.dev');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.getAttribute('rel')).toContain('noopener');
    expect(a?.textContent?.replace(/\s/g, '')).toBe('AdoonDev');
  });

  it('shows the current year', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2031-05-01'));
    expect((await render()).textContent).toContain('© 2031');
  });

  it('shows projected content as the note', async () => {
    const fixture = TestBed.createComponent(HostWithNote);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-site-footer .note')?.textContent).toBe('Nota');
  });
});
