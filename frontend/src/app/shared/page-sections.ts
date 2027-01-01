import { computed, Injectable, signal } from '@angular/core';

const CLOSED_KEY = 'zonedose.closed-sections';

/** A section in the page, as the menu needs it. */
export interface SectionEntry {
  key: string;
  heading: string;
  element: HTMLElement;
  /** Scrolls to the section and puts the focus on its heading. */
  show(): void;
}

/**
 * The sections of the page on screen and which are closed. Each PageSection
 * adds itself, so the menu lists only those this page really has.
 */
@Injectable({ providedIn: 'root' })
export class PageSections {
  private readonly entries = signal<SectionEntry[]>([]);
  private readonly closed = signal(readClosed());

  /** In the order of the page, whatever the order they appeared in. */
  readonly list = this.entries.asReadonly();
  readonly allClosed = computed(() => this.entries().every(({ key }) => !this.isOpen(key)));

  add(entry: SectionEntry): void {
    this.entries.update((entries) =>
      [...entries, entry].sort((a, b) =>
        a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      ),
    );
  }

  remove(entry: SectionEntry): void {
    this.entries.update((entries) => entries.filter((e) => e !== entry));
  }

  isOpen(key: string): boolean {
    return !this.closed().includes(key);
  }

  /** Opens or closes some sections; those of other pages stay as they were. */
  set(keys: readonly string[], open: boolean): void {
    // Read again: another tab may have written the list
    const others = readClosed().filter((key) => !keys.includes(key));
    const closed = open ? others : [...others, ...keys];
    this.closed.set(closed);
    writeClosed(closed);
  }

  setAll(open: boolean): void {
    this.set(
      this.entries().map(({ key }) => key),
      open,
    );
  }
}

// localStorage can be unavailable (private mode, blocked storage): the
// sections are then all open again at the next page.
function readClosed(): string[] {
  try {
    const keys: unknown = JSON.parse(globalThis.localStorage?.getItem(CLOSED_KEY) ?? '[]');
    return Array.isArray(keys) ? keys.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

function writeClosed(keys: string[]): void {
  try {
    globalThis.localStorage?.setItem(CLOSED_KEY, JSON.stringify(keys));
  } catch {
    // see readClosed
  }
}
