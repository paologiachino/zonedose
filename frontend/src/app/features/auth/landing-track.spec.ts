import { TestBed } from '@angular/core/testing';

import { isWellFormedPath } from '../../../testing/svg-path';
import { LandingTrack } from './landing-track';

describe('LandingTrack', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(LandingTrack);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('is hidden from screen readers', async () => {
    expect((await render()).getAttribute('aria-hidden')).toBe('true');
  });

  it('draws seven contour lines and a well-formed profile', async () => {
    const paths = [...(await render()).querySelectorAll('path')];
    expect(paths.length).toBe(9);
    paths.forEach((path) => expect(isWellFormedPath(path.getAttribute('d') ?? '')).toBe(true));
  });
});
