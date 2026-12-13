import { matches } from './search';

describe('matches', () => {
  it('finds the words anywhere, in any order', () => {
    expect(matches('Synthetic long climb', 'climb synth')).toBe(true);
    expect(matches('Synthetic long climb', 'climb short')).toBe(false);
  });

  it('ignores case, accents and the kind of apostrophe', () => {
    expect(matches('Salita della Città', 'CITTA')).toBe(true);
    expect(matches('Colle dell’Orso', "dell'orso")).toBe(true);
    expect(matches('Perche no', 'perché')).toBe(true);
  });

  it('finds everything with no words', () => {
    expect(matches('Synthetic climb', '')).toBe(true);
    expect(matches('', '  ')).toBe(true);
  });
});
