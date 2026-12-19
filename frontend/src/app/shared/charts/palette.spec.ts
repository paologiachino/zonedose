import { CORAL, NAVY, withAlpha } from './palette';

describe('palette', () => {
  it('uses the theme navy and coral', () => {
    expect(NAVY).toBe('#151b2c');
    expect(CORAL).toBe('#ff5a4e');
  });

  it('adds transparency to a theme colour', () => {
    expect(withAlpha(NAVY, 0.35)).toBe('rgba(21, 27, 44, 0.35)');
  });
});
