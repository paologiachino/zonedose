import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { settle } from '../../../testing/settle';
import { PlanSimilar } from './plan-similar';
import { RoutesService } from './routes.service';

describe('PlanSimilar', () => {
  async function show(planner: () => Promise<boolean>): Promise<HTMLAnchorElement | null> {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: RoutesService, useValue: { planner } }],
    });
    const fixture = TestBed.createComponent(PlanSimilar);
    fixture.componentRef.setInput('kind', 'activity');
    fixture.componentRef.setInput('tourId', 5);
    await settle(fixture);
    return (fixture.nativeElement as HTMLElement).querySelector('a');
  }

  it('goes to the planner with the tour to start from', async () => {
    const link = await show(async () => true);
    expect(link?.textContent).toBe('Pianifica tour simile');
    expect(link?.getAttribute('href')).toBe('/routes/new?activity=5');
  });

  it('is not there where a route cannot be drawn, or nobody answers', async () => {
    expect(await show(async () => false)).toBeNull();
    TestBed.resetTestingModule();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await show(() => Promise.reject(new Error('down')))).toBeNull();
    expect(logged).toHaveBeenCalledOnce();
  });
});
