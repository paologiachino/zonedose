import { describe, expect, it } from 'vitest';

import { bandFigures, bandProfilePath, Figure, splitUnit } from './detail-figures';

const f = (label: string, value = '1'): Figure => ({ label, value });
const labels = (figures: Figure[]) => figures.map((x) => x.label);

describe('bandFigures', () => {
  it('puts distance, duration, average heart rate and elevation gain in the band', () => {
    const all = [
      'Distanza',
      'Durata',
      'Tempo in movimento',
      'Passo medio',
      'Passo corretto per pendenza',
      'Frequenza cardiaca media',
      'Frequenza cardiaca massima',
      'Dislivello positivo',
      'Dislivello negativo',
      'Calorie',
    ].map((l) => f(l));
    const { tiles, rest } = bandFigures(all);
    expect(labels(tiles)).toEqual(['Distanza', 'Durata', 'FC media', 'Dislivello']);
    expect(labels(rest)).toEqual([
      'Tempo in movimento',
      'Passo medio',
      'Passo corretto per pendenza',
      'Frequenza cardiaca massima',
      'Dislivello negativo',
      'Calorie',
    ]);
  });

  it('keeps the values of the figures it relabels', () => {
    const { tiles } = bandFigures([f('Frequenza cardiaca media', '148 bpm')]);
    expect(tiles).toEqual([{ label: 'FC media', value: '148 bpm' }]);
  });

  it('shows what an indoor workout has, with nothing left over', () => {
    const { tiles, rest } = bandFigures([f('Durata'), f('Frequenza cardiaca media'), f('Calorie')]);
    expect(labels(tiles)).toEqual(['Durata', 'FC media', 'Calorie']);
    expect(rest).toEqual([]);
  });

  it('fills up to four with the first other figures, in page order', () => {
    const { tiles, rest } = bandFigures([
      f('Distanza'),
      f('Durata'),
      f('Tempo in movimento'),
      f('Velocità media'),
      f('Calorie'),
    ]);
    expect(labels(tiles)).toEqual(['Distanza', 'Durata', 'Tempo in movimento', 'Velocità media']);
    expect(labels(rest)).toEqual(['Calorie']);
  });
});

describe('bandProfilePath', () => {
  it('has nothing to draw with fewer than two altitudes', () => {
    expect(bandProfilePath([], 1000, 60)).toBeNull();
    expect(bandProfilePath([null, 5], 1000, 60)).toBeNull();
  });

  it('runs from left to right, the lowest point at the bottom, skipping gaps', () => {
    expect(bandProfilePath([100, null, 200], 1000, 60)).toBe('M0 60L1000 0');
    expect(bandProfilePath([100, 150, 200], 1000, 60)).toBe('M0 60L500 30L1000 0');
  });

  it('draws a flat profile across the middle', () => {
    expect(bandProfilePath([50, 50], 1000, 60)).toBe('M0 30L1000 30');
  });

  it('keeps at most 200 points', () => {
    const many = Array.from({ length: 1000 }, (_, i) => Math.sin(i / 50) * 100);
    const path = bandProfilePath(many, 1000, 60)!;
    expect(path.match(/[ML]/g)!.length).toBeLessThanOrEqual(200);
    expect(path.startsWith('M0 ')).toBe(true);
    expect(path).toMatch(/L1000 [\d.]+$/);
  });
});

describe('splitUnit', () => {
  it('splits a trailing unit from the number, so the tile draws it small', () => {
    expect(splitUnit('14,00 km')).toEqual({ value: '14,00', unit: 'km' });
    expect(splitUnit('133 bpm')).toEqual({ value: '133', unit: 'bpm' });
    expect(splitUnit('5:12 /km')).toEqual({ value: '5:12', unit: '/km' });
  });

  it('keeps a value without a unit whole', () => {
    expect(splitUnit('55:26')).toEqual({ value: '55:26', unit: undefined });
  });
});
