import {
  CORAL,
  CORAL_SOFT,
  MUTED_ON_NAVY,
  NAVY,
  NAVY_TRACK,
  SLEEP_AWAKE,
  SLEEP_REM,
  withAlpha,
} from './palette';

describe('palette', () => {
  it('uses the theme navy and coral', () => {
    expect(NAVY).toBe('#151b2c');
    expect(CORAL).toBe('#ff5a4e');
  });

  it('has the colours of the navy band', () => {
    expect([CORAL_SOFT, SLEEP_REM, SLEEP_AWAKE, MUTED_ON_NAVY, NAVY_TRACK]).toEqual([
      '#ffa79f',
      '#7f8aa8',
      '#e6e3dc',
      '#b3b8c6',
      '#232c45',
    ]);
  });

  it('adds transparency to a theme colour', () => {
    expect(withAlpha(NAVY, 0.35)).toBe('rgba(21, 27, 44, 0.35)');
  });
});
