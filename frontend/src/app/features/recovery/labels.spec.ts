import { num } from './labels';

describe('num', () => {
  it('writes Italian digits with a dot every three digits, four-digit numbers included', () => {
    expect(num(1482)).toBe('1.482');
    expect(num(11482)).toBe('11.482');
    expect(num(-1482)).toBe('-1.482');
    expect(num(482)).toBe('482');
    expect(num(1482.5)).toBe('1.482,5');
    expect(num(54.3)).toBe('54,3');
  });

  it('writes a dash when there is no value', () => {
    expect(num(null)).toBe('—');
    expect(num(undefined)).toBe('—');
  });
});
