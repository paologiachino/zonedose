import {
  ALERT,
  badge,
  button,
  chip,
  INPUT,
  LINK,
  NAME_LINK,
  NOTICE,
  segment,
  WARNING,
} from './ui-classes';

const has = (classes: string, ...want: string[]) =>
  want.forEach((c) => expect(classes.split(/\s+/)).toContain(c));

describe('ui classes', () => {
  it('styles a success line and a warning box', () => {
    has(NOTICE, 'rounded-2xl', 'border-hairline', 'bg-white', 'text-ok');
    has(WARNING, 'rounded-2xl', 'bg-pearl', 'text-navy');
    for (const c of [NOTICE, WARNING]) expect(c).not.toMatch(/green-|amber-/);
  });

  it('gives buttons three roles on paper and one on navy, all 8 px', () => {
    has(button('primary'), 'rounded-lg', 'bg-navy', 'text-white', 'focus-visible:outline-navy');
    has(button('secondary'), 'rounded-lg', 'border', 'border-line', 'bg-white', 'text-navy');
    has(button('danger'), 'rounded-lg', 'border', 'border-danger-line', 'bg-white', 'text-danger');
    has(
      button('on-navy'),
      'rounded-lg',
      'border',
      'border-white/16',
      'bg-white/8',
      'text-white',
      'focus-visible:outline-white',
    );
  });

  it('draws badges pearl on paper and white 10 % on navy, 6 px', () => {
    has(badge(), 'rounded-md', 'bg-pearl', 'text-navy');
    has(badge('dark'), 'rounded-md', 'bg-white/10', 'text-white');
  });

  it('fills a chosen chip navy and a chosen segment coral with navy text', () => {
    has(chip(true), 'border-navy', 'bg-navy', 'text-white');
    has(chip(false), 'border-line', 'bg-white', 'text-navy');
    has(segment(true), 'bg-coral', 'text-navy');
    has(segment(false), 'text-white');
    expect(segment(true)).not.toMatch(/text-white/);
  });

  it('styles inputs, links and alerts with the theme', () => {
    has(INPUT, 'rounded-lg', 'border', 'border-line', 'bg-paper');
    has(LINK, 'text-coral-deep');
    has(NAME_LINK, 'font-bold', 'text-navy');
    has(ALERT, 'border-danger-line', 'bg-white', 'text-danger');
    for (const c of [button('primary'), chip(true), INPUT, LINK, ALERT]) {
      expect(c).not.toMatch(/slate-|indigo-|gray-|truncate/);
    }
  });
});
