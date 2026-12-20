import { dayDetail } from '../../../testing/daily';
import { BAND_BADGE } from './labels';
import { Figure, figures, hrvBadge, splitFigures } from './metrics';

const make = (count: number): Figure[] =>
  Array.from({ length: count }, (_, i) => ({ label: `F${i}`, value: String(i), note: '' }));

describe('splitFigures', () => {
  it('splits the first four figures into tiles and the rest into chips', () => {
    const nine = splitFigures(make(9));
    expect(nine.tiles.map((f) => f.label)).toEqual(['F0', 'F1', 'F2', 'F3']);
    expect(nine.chips.map((f) => f.label)).toEqual(['F4', 'F5', 'F6', 'F7', 'F8']);
    const three = splitFigures(make(3));
    expect(three.tiles).toHaveLength(3);
    expect(three.chips).toEqual([]);
  });
});

describe('hrvBadge', () => {
  it('gives the HRV status as a badge on navy, not as a figure', () => {
    const day = dayDetail('2026-12-05', { hrv_status: 'BALANCED', hrv_last_night: 52 });
    expect(hrvBadge(day)).toEqual({ label: 'Bilanciato', classes: BAND_BADGE.ok });
    expect(hrvBadge(dayDetail('2026-12-05', { hrv_status: 'POOR' }))?.classes).toBe(
      BAND_BADGE.alert,
    );
    expect(hrvBadge(dayDetail('2026-12-05', { hrv_status: null }))).toBeNull();
    expect(hrvBadge(dayDetail('2026-12-05', { hrv_status: 'NONE' }))).toBeNull();
    expect(figures('hrv', day, []).map((f) => f.label)).not.toContain('Stato');
  });
});
