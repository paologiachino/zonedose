import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MetricCard } from './metric-card';

@Component({
  imports: [MetricCard],
  template: `
    <app-metric-card label="HRV notte" value="62" unit="ms" detail="media 7g 58" [link]="['/hrv']">
      <span badge data-testid="badge">Bilanciato</span>
      <svg data-testid="chart"></svg>
    </app-metric-card>
  `,
})
class Host {}

describe('MetricCard', () => {
  function render(): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('is a raised card on the navy band, badge above the label, chart at the bottom', () => {
    const el = render();
    const card = el.querySelector('article') as HTMLElement;
    expect(card.classList).toContain('bg-navy-raised');
    expect(card.classList).toContain('text-white');
    const title = card.querySelector('h3') as HTMLElement;
    expect(title.textContent).toContain('HRV notte');
    expect(title.querySelector('a')?.getAttribute('href')).toBe('/hrv');
    const badge = card.querySelector('[data-testid=badge]') as HTMLElement;
    expect(badge.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.querySelector('.bg-coral')).not.toBeNull();
    const detail = [...card.querySelectorAll('p')].find((p) => p.textContent?.includes('media'));
    expect(detail?.classList).toContain('text-muted-on-navy');
    const chart = card.querySelector('[data-testid=chart]') as HTMLElement;
    expect(detail!.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lets the unit drop under a wide value on a narrow phone card', () => {
    const el = render();
    const value = [...el.querySelectorAll('p')].find((p) => p.textContent?.includes('62'));
    expect(value?.classList).toContain('flex-wrap');
  });
});
