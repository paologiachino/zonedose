/** Number of arguments each SVG path command takes (the commands our drawings use). */
const ARITY: Record<string, number> = { M: 2, L: 2, C: 6, S: 4, Z: 0 };

/**
 * True when every command in the path data `d` has a whole number of argument groups.
 * Browsers stop drawing at the first malformed command and log an error; jsdom does not
 * parse path data, so tests check it with this.
 */
export function isWellFormedPath(d: string): boolean {
  return [...d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)].every(([, command, args]) => {
    const count = args.trim() === '' ? 0 : args.trim().split(/[\s,]+/).length;
    const arity = ARITY[command.toUpperCase()];
    return arity === 0 ? count === 0 : arity !== undefined && count > 0 && count % arity === 0;
  });
}
