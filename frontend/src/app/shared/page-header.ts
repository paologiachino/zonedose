import { Component, computed, input } from '@angular/core';

/**
 * Page title block: breadcrumb trail (last item is the current page), heading,
 * optional subtitle. Projected content goes on the right (page actions).
 * `dark` is for the dashboard's navy band.
 */
@Component({
  selector: 'app-page-header',
  host: { class: 'block' },
  template: `
    <div
      class="flex flex-wrap justify-between gap-4"
      [class.items-end]="align() === 'end'"
      [class.items-start]="align() === 'start'"
    >
      <!-- A long name without spaces wraps instead of widening the page -->
      <div class="max-w-full min-w-0 wrap-anywhere">
        <nav aria-label="Percorso" class="text-sm" [class]="tones().soft">
          @for (item of trail(); track $index; let last = $last) {
            @if (last) {
              <span aria-current="page" class="font-medium" [class]="tones().strong">{{
                item
              }}</span>
            } @else {
              <span>{{ item }}</span>
              <span aria-hidden="true" class="px-1.5">/</span>
            }
          }
        </nav>
        <h1
          class="mt-1 font-display text-3xl font-semibold wrap-break-word"
          [class]="tones().strong"
        >
          {{ heading() }}
        </h1>
        @if (subtitle(); as text) {
          <p class="mt-1" [class]="tones().soft">{{ text }}</p>
        }
      </div>
      <div class="flex flex-wrap items-center gap-2"><ng-content /></div>
    </div>
  `,
})
export class PageHeader {
  readonly trail = input.required<readonly string[]>();
  readonly heading = input.required<string>();
  readonly subtitle = input<string>();
  readonly tone = input<'light' | 'dark'>('light');
  /**
   * How the title and the actions line up: at the bottom, or at the top when an
   * action can grow taller than the title (the band's compare panel opens there).
   */
  readonly align = input<'end' | 'start'>('end');

  protected readonly tones = computed(() =>
    this.tone() === 'dark'
      ? { strong: 'text-white', soft: 'text-muted-on-navy' }
      : { strong: 'text-navy', soft: 'text-navy/70' },
  );
}
