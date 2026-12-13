/** Milliseconds of quiet typing before a search runs. */
export const SEARCH_DELAY_MS = 300;

/** True if every word searched is somewhere in the text, in any order and whatever the case and the accents. */
export function matches(text: string, search: string): boolean {
  const plain = simplify(text);
  return simplify(search)
    .split(/\s+/)
    .every((word) => plain.includes(word));
}

/** "Città dell’Orso" -> "citta dell'orso": a phone's keyboard writes the curly apostrophe by itself. */
function simplify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[‘’]/g, "'")
    .toLowerCase();
}
