import { TestBed } from '@angular/core/testing';

import { HR_ZONE_COLOURS } from '../activities/format';
import { isWellFormedPath } from '../../../testing/svg-path';
import { ActivityPreview } from './activity-preview';

/** jsdom reports inline colours as rgb(...). */
const hexToRgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

describe('ActivityPreview', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(ActivityPreview);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('uses no weight above bold and no ad hoc radius', async () => {
    const el = await render();
    expect(el.querySelectorAll('.font-extrabold').length).toBe(0);
    expect(el.querySelectorAll('[class*="rounded-["]').length).toBe(0);
  });

  it('says the activity is an example', async () => {
    const el = await render();
    expect(el.querySelector('article')?.getAttribute('aria-label')).toContain('dati di esempio');
    expect(el.textContent).toContain('dati di esempio');
  });

  it('colours the zones like the activity charts', async () => {
    const segments = [...(await render()).querySelectorAll<HTMLElement>('[data-zone]')];
    expect(segments.map((s) => s.style.backgroundColor)).toEqual(HR_ZONE_COLOURS.map(hexToRgb));
    expect(segments.map((s) => s.style.flexGrow)).toEqual(['12', '38', '30', '15', '5']);
  });

  it('keeps the navy zone shades apart and ties each label to its shade', async () => {
    const el = await render();
    const strip = el.querySelector('[data-zone]')!.parentElement as HTMLElement;
    expect(strip.classList).toContain('gap-0.5');
    const swatches = [...el.querySelectorAll<HTMLElement>('[data-zone-swatch]')];
    expect(swatches.map((s) => s.style.backgroundColor)).toEqual(HR_ZONE_COLOURS.map(hexToRgb));
    expect(swatches.map((s) => s.parentElement?.textContent?.trim())).toEqual([
      'Z1 12%',
      'Z2 38%',
      'Z3 30%',
      'Z4 15%',
      'Z5 5%',
    ]);
  });

  it('numbers the four features and hides the numbers from screen readers', async () => {
    const badges = [...(await render()).querySelectorAll('[data-badge]')];
    expect(badges.map((b) => b.textContent?.trim()).sort()).toEqual(['1', '2', '3', '4']);
    badges.forEach((b) => expect(b.getAttribute('aria-hidden')).toBe('true'));
  });

  it('draws a well-formed elevation profile', async () => {
    const paths = [...(await render()).querySelectorAll('svg path')];
    expect(paths.length).toBe(2);
    paths.forEach((path) => expect(isWellFormedPath(path.getAttribute('d') ?? '')).toBe(true));
  });

  it('shows the sample metrics', async () => {
    const text = (await render()).textContent ?? '';
    for (const value of ['64 km', '1.280 m', '212 W', 'Training Effect 3,8']) {
      expect(text).toContain(value);
    }
  });
});
