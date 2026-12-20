import { TestBed } from '@angular/core/testing';

import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { HR_ZONE_RAMP } from '../../shared/charts/palette';
import { zones } from './format';
import { ZoneBars } from './zone-bars';

describe('ZoneBars', () => {
  it('sits in a white raised card with no old colours', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: ChartRenderer, useValue: new FakeChartRenderer() }],
    });
    const fixture = TestBed.createComponent(ZoneBars);
    fixture.componentRef.setInput('title', 'Frequenza cardiaca');
    fixture.componentRef.setInput('zones', zones([60, 30, 10, 0, 0]));
    fixture.componentRef.setInput('colours', HR_ZONE_RAMP);
    fixture.componentRef.setInput('figures', [{ label: 'Media', text: '150 bpm', zone: 3 }]);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const card = el.firstElementChild;
    for (const c of ['rounded-2xl', 'border-hairline', 'bg-white', 'shadow-raised']) {
      expect(card?.classList).toContain(c);
    }
    expect(el.querySelector('li span')?.classList).toContain('text-muted');
    expect(el.innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });
});
