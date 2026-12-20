import {
  CORAL,
  GRID,
  HR_ZONE_RAMP,
  MUTED,
  POWER_ZONE_RAMP,
  SERIES,
  zoneRamp,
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

  it('mixes navy over white for the zones, Z1 lightest and the last zone full navy', () => {
    expect(zoneRamp([0, 0.5, 1])).toEqual(['#ffffff', '#8a8d96', '#151b2c']);
    expect(HR_ZONE_RAMP).toEqual(['#c5c6ca', '#9d9fa6', '#737680', '#444956', '#151b2c']);
    expect(POWER_ZONE_RAMP).toEqual([
      '#d0d1d5',
      '#b4b6bb',
      '#9698a0',
      '#777b85',
      '#575b67',
      '#363b4a',
      '#151b2c',
    ]);
  });

  it('draws a first series in navy and a second in coral, on light grid lines', () => {
    expect(SERIES).toEqual({ first: '#151b2c', second: '#ff5a4e' });
    expect([GRID, MUTED]).toEqual(['#ece7dc', '#6b6558']);
  });

  it('adds transparency to a theme colour', () => {
    expect(withAlpha(NAVY, 0.35)).toBe('rgba(21, 27, 44, 0.35)');
  });
});
