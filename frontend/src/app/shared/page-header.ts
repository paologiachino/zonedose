import { Component, input } from '@angular/core';

/**
 * Page title block: breadcrumb trail (last item is the current page), heading,
 * optional subtitle. Projected content goes on the right (page actions).
 */
@Component({
  selector: 'app-page-header',
  host: { class: 'block' },
  template: `
    <div class="flex flex-wrap items-end justify-between gap-4">
      <!-- A long name without spaces wraps instead of widening the page -->
      <div class="max-w-full min-w-0 wrap-anywhere">
        <nav aria-label="Percorso" class="text-sm text-navy/70">
          @for (item of trail(); track $index; let last = $last) {
            @if (last) {
              <span aria-current="page" class="font-medium text-navy">{{ item }}</span>
            } @else {
              <span>{{ item }}</span>
              <span aria-hidden="true" class="px-1.5">/</span>
            }
          }
        </nav>
        <h1 class="mt-1 font-display text-3xl font-semibold text-navy">{{ heading() }}</h1>
        @if (subtitle(); as text) {
          <p class="mt-1 text-navy/70">{{ text }}</p>
        }
      </div>
      <div class="flex items-center gap-2"><ng-content /></div>
    </div>
  `,
})
export class PageHeader {
  readonly trail = input.required<readonly string[]>();
  readonly heading = input.required<string>();
  readonly subtitle = input<string>();
}
