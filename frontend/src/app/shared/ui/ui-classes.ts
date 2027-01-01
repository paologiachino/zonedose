/**
 * Class strings for the pieces that sit on an element of their own: a button
 * style must work on a <button> and on an <a>, so these are classes, not
 * components. Class names are written in full so Tailwind finds them.
 */

export type ButtonRole = 'primary' | 'secondary' | 'danger' | 'on-navy';

const FOCUS_ON_PAPER =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy';
const FOCUS_ON_NAVY =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-bold whitespace-nowrap disabled:opacity-50';

const BUTTON_ROLES: Record<ButtonRole, string> = {
  primary: `border border-navy bg-navy text-white hover:bg-navy/90 ${FOCUS_ON_PAPER}`,
  secondary: `border border-line bg-white text-navy hover:bg-pearl ${FOCUS_ON_PAPER}`,
  danger: `border border-danger-line bg-white text-danger hover:bg-pearl ${FOCUS_ON_PAPER}`,
  'on-navy': `border border-white/16 bg-white/8 text-white hover:bg-white/14 ${FOCUS_ON_NAVY}`,
};

/** A button (or a link that looks like one) in one of its four roles. */
export function button(role: ButtonRole): string {
  return `${BUTTON_BASE} ${BUTTON_ROLES[role]}`;
}

/** A small label such as a sport: pearl on paper, white 10 % on navy. */
export function badge(tone: 'light' | 'dark' = 'light'): string {
  const colours = tone === 'dark' ? 'bg-white/10 text-white' : 'bg-pearl text-navy';
  return `inline-block rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap ${colours}`;
}

/** A filter chip on paper: chosen navy with white text, the others white. */
export function chip(on: boolean): string {
  const colours = on
    ? 'border-navy bg-navy text-white'
    : 'border-line bg-white text-navy hover:bg-pearl';
  return `shrink-0 rounded-lg border px-3.5 py-1.5 text-sm font-bold whitespace-nowrap ${FOCUS_ON_PAPER} ${colours}`;
}

/** One option of a segmented control on navy: chosen coral with navy text. */
export function segment(on: boolean): string {
  const colours = on ? 'bg-coral text-navy shadow-sm' : 'text-white hover:bg-white/10';
  return `rounded-lg px-3 py-2 text-sm font-bold whitespace-nowrap sm:px-4 ${FOCUS_ON_NAVY} ${colours}`;
}

const SWITCH_BASE =
  'relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full transition-colors before:absolute before:top-0.5 before:left-0.5 before:h-4 before:w-4 before:rounded-full before:bg-white before:shadow before:transition-transform checked:before:translate-x-4 forced-colors:appearance-auto';

/** An on/off switch, on an <input type="checkbox" role="switch">. */
export const SWITCH = `${SWITCH_BASE} bg-muted/70 checked:bg-navy ${FOCUS_ON_PAPER}`;

/** The same on navy. */
export const SWITCH_ON_NAVY = `${SWITCH_BASE} bg-white/30 checked:bg-coral ${FOCUS_ON_NAVY}`;

/** Text fields, selects and date inputs on paper. */
export const INPUT = `w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-[15px] text-navy ${FOCUS_ON_PAPER}`;

/** A label above its field. */
export const FIELD_LABEL = 'flex flex-col gap-1.5 text-[13px] font-bold';

/** A plain link in running text or next to a heading. */
export const LINK = 'font-bold text-coral-deep hover:underline';

/** A link that is an item's name: an activity, a segment. */
export const NAME_LINK = `font-bold text-navy hover:underline wrap-break-word ${FOCUS_ON_PAPER}`;

/** An error box on paper. */
export const ALERT = 'rounded-2xl border border-danger-line bg-white px-4 py-3 text-danger';

/** A success line: what just went well, in green on a white card. */
export const NOTICE = 'rounded-2xl border border-hairline bg-white px-4 py-3 text-sm text-ok';

/** Something to know, not an error: a pearl box with navy text. */
export const WARNING = 'rounded-2xl bg-pearl px-4 py-3 text-sm text-navy';
