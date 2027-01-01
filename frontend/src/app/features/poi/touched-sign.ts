import { COLOURS, DROP, HEAD, SYMBOLS, VIEW_BOX } from './poi-signs';

/** The place just touched on a map: a drop like the others, bigger, with a plus. */
export function touchedSign(): HTMLElement {
  const { drop, edge, symbol } = COLOURS.new;
  const element = document.createElement('div');
  // A touch there is for the map under it
  element.style.pointerEvents = 'none';
  element.innerHTML = `<svg aria-hidden="true" viewBox="${VIEW_BOX}" width="40" height="48">
    <path d="${DROP}" fill="${drop}" stroke="${edge}" stroke-width="2" />
    <path d="${SYMBOLS.new.line}" transform="translate(0 ${-HEAD})" stroke="${symbol}" stroke-width="2.5" stroke-linecap="round" />
  </svg>`;
  return element;
}
