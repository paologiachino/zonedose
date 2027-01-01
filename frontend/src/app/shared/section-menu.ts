import { afterNextRender, Component, inject, Injector } from '@angular/core';

import { PageSections, SectionEntry } from './page-sections';

/**
 * The sections of the page in a row that stays at the top while scrolling: one
 * press goes to a section, the last button closes or opens them all. On a
 * narrow screen the names scroll sideways and the button stays in view.
 */
@Component({
  selector: 'app-section-menu',
  // The host is what sticks: inside a box of its own height it could not move. From md on, the
  // bar of the site (Shell) sticks above it.
  host: { class: 'sticky top-0 z-20 empty:hidden md:top-14' },
  template: `
    @if (sections.list().length > 1) {
      <div
        class="-mx-3.5 flex items-center gap-3 border-b border-hairline bg-paper px-3.5 py-2 sm:-mx-6 sm:px-6 md:-mx-10 md:px-10"
      >
        <nav aria-label="Sezioni della pagina" class="min-w-0 flex-1 overflow-x-auto">
          <ul class="flex gap-2 p-0.5">
            @for (s of sections.list(); track s.key) {
              <li class="shrink-0">
                <button
                  type="button"
                  class="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-bold whitespace-nowrap text-navy hover:bg-pearl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                  (click)="go(s)"
                >
                  {{ s.heading }}
                </button>
              </li>
            }
          </ul>
        </nav>
        <button
          type="button"
          class="flex shrink-0 items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-bold text-navy hover:bg-pearl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
          [title]="sections.allClosed() ? 'Apri tutte' : 'Chiudi tutte'"
          (click)="sections.setAll(sections.allClosed())"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            class="h-4 w-4"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            @if (sections.allClosed()) {
              <path d="m4 6 4-4 4 4M4 10l4 4 4-4" />
            } @else {
              <path d="m4 2 4 4 4-4M4 14l4-4 4 4" />
            }
          </svg>
          <!-- On a phone the icon alone leaves room for the names -->
          <span class="sr-only sm:not-sr-only">{{
            sections.allClosed() ? 'Apri tutte' : 'Chiudi tutte'
          }}</span>
        </button>
      </div>
    }
  `,
})
export class SectionMenu {
  protected readonly sections = inject(PageSections);
  private readonly injector = inject(Injector);

  protected go(section: SectionEntry): void {
    this.sections.set([section.key], true);
    // Once open: at the end of the page there would be nothing to scroll to
    afterNextRender(() => section.show(), { injector: this.injector });
  }
}
