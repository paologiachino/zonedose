import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  contentChild,
  input,
  linkedSignal,
  signal,
  TemplateRef,
} from '@angular/core';

const CLOSED_KEY = 'zonedose.closed-sections';

/**
 * A section of a page under a heading that opens and closes it. Which ones are
 * closed is kept in this browser, by key.
 *
 * The content comes as an `<ng-template>`: it is created the first time the
 * section is open, since a map or a chart drawn while hidden has no size, and
 * from then on it is only hidden, so a map stays where it was left.
 */
@Component({
  selector: 'app-page-section',
  imports: [NgTemplateOutlet],
  template: `
    <section [attr.aria-labelledby]="key() + '-title'">
      <h2 [id]="key() + '-title'" [class]="headingClass()">
        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 rounded-md text-left [text-transform:inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          [attr.aria-expanded]="open()"
          [attr.aria-controls]="key() + '-content'"
          (click)="toggle()"
        >
          {{ heading() }}
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            class="h-5 w-5 shrink-0 transition-transform motion-reduce:transition-none"
            [class.-rotate-90]="!open()"
            fill="none"
          >
            <path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="1.8" />
          </svg>
        </button>
      </h2>
      <div [id]="key() + '-content'" [hidden]="!open()" class="pt-2">
        @if (opened()) {
          <ng-container [ngTemplateOutlet]="content()" />
        }
      </div>
    </section>
  `,
})
export class PageSection {
  /** Names the section in the page and in what the browser keeps. */
  readonly key = input.required<string>();
  readonly heading = input.required<string>();
  readonly headingClass = input('text-lg font-semibold');

  protected readonly content = contentChild.required(TemplateRef);

  private readonly closed = signal(readClosed());
  protected readonly open = computed(() => !this.closed().includes(this.key()));
  /** Open now or before: the content is there. */
  protected readonly opened = linkedSignal<boolean, boolean>({
    source: this.open,
    computation: (open, previous) => open || (previous?.value ?? false),
  });

  protected toggle(): void {
    // Read again: the other sections of the page write the same list
    const others = readClosed().filter((key) => key !== this.key());
    const closed = this.open() ? [...others, this.key()] : others;
    this.closed.set(closed);
    writeClosed(closed);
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
