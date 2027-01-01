import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  contentChild,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  TemplateRef,
  viewChild,
} from '@angular/core';

import { PageSections, SectionEntry } from './page-sections';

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
    <!-- The margin leaves room for the menu, which stays at the top -->
    <section class="scroll-mt-16 md:scroll-mt-30" [attr.aria-labelledby]="key() + '-title'">
      <h2 [id]="key() + '-title'" [class]="headingClass()">
        <button
          #toggleButton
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

  private readonly toggleButton = viewChild.required<ElementRef<HTMLButtonElement>>('toggleButton');
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly sections = inject(PageSections);
  protected readonly open = computed(() => this.sections.isOpen(this.key()));
  /** Open now or before: the content is there. */
  protected readonly opened = linkedSignal<boolean, boolean>({
    source: this.open,
    computation: (open, previous) => open || (previous?.value ?? false),
  });

  constructor() {
    let entry: SectionEntry | undefined;
    // Once in the page: its place among the others is known only then
    afterNextRender(() => {
      entry = {
        key: this.key(),
        heading: this.heading(),
        element: this.element,
        show: () => this.show(),
      };
      this.sections.add(entry);
    });
    inject(DestroyRef).onDestroy(() => entry && this.sections.remove(entry));
  }

  protected toggle(): void {
    this.sections.set([this.key()], !this.open());
  }

  private show(): void {
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.toggleButton().nativeElement.focus({ preventScroll: true });
    this.element.querySelector('section')?.scrollIntoView({
      behavior: reduced ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}
