import { NgTemplateOutlet } from '@angular/common';
import { Component, contentChild, input, linkedSignal, model, TemplateRef } from '@angular/core';

/**
 * A part of a box over a map, that its title opens and closes. Its content, an `<ng-template>`, is
 * made the first time it is open: a chart drawn while hidden has no size.
 */
@Component({
  selector: 'app-box-section',
  imports: [NgTemplateOutlet],
  host: { class: 'block border-t border-hairline' },
  template: `
    <h2 class="text-sm font-bold">
      <button
        type="button"
        class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
        [attr.aria-expanded]="open()"
        (click)="open.set(!open())"
      >
        {{ heading() }}
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          class="h-3.5 w-3.5 shrink-0"
          [class.rotate-180]="open()"
          fill="none"
        >
          <path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="2" />
        </svg>
      </button>
    </h2>
    <div class="pb-3" [hidden]="!open()">
      @if (opened()) {
        <ng-container [ngTemplateOutlet]="content()" />
      }
    </div>
  `,
})
export class BoxSection {
  readonly heading = input.required<string>();
  readonly open = model(false);
  protected readonly content = contentChild.required(TemplateRef);
  /** Open now or before: the content is there. */
  protected readonly opened = linkedSignal<boolean, boolean>({
    source: this.open,
    computation: (open, previous) => open || (previous?.value ?? false),
  });
}
