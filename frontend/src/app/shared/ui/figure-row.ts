import { Component, computed, input } from '@angular/core';

/** Figures in a row: the number large with its unit, and under it what it is. */
@Component({
  selector: 'app-figure-row',
  host: { class: 'flex flex-wrap gap-x-4 gap-y-1 tabular-nums' },
  template: `
    @for (f of parts(); track f.label) {
      <span class="flex flex-col">
        <span class="text-lg leading-tight font-bold whitespace-nowrap"
          >{{ f.number }}<span class="text-xs">&ngsp;{{ f.unit }}&ngsp;</span></span
        >
        <span class="text-xs font-normal text-muted">{{ f.label }}</span>
      </span>
    }
  `,
})
export class FigureRow {
  /** Values as they are written: "52,8 km", "1:20:05". */
  readonly figures = input.required<readonly { label: string; value: string }[]>();

  protected readonly parts = computed(() =>
    this.figures().map(({ label, value }) => {
      const [number, unit] = value.split(/\s/);
      return { label, number, unit };
    }),
  );
}
