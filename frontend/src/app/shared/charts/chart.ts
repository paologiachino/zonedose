import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { ChartHandle, ChartOption, ChartRenderer } from './chart-renderer';

/**
 * One ECharts chart. Feature components build the option (plain data, easy
 * to test) and this draws it, redraws it when it changes, forwards the events
 * asked for and disposes the chart with the component.
 */
@Component({
  selector: 'app-chart',
  template: `
    @if (failed()) {
      <!-- ECharts could not be loaded: say in words what the chart shows -->
      <p class="text-sm text-slate-600">{{ label() }}</p>
    }
    <div
      #chart
      class="w-full"
      [class.hidden]="failed()"
      [style.height]="height()"
      role="img"
      [attr.aria-label]="label()"
    ></div>
  `,
})
export class Chart {
  readonly option = input.required<ChartOption>();
  /** What the chart shows, for screen readers: a canvas says nothing. */
  readonly label = input.required<string>();
  readonly height = input('16rem');
  /** ECharts events to forward through chartEvent. */
  readonly events = input<string[]>([]);
  /** Charts of the same group move their pointers and tooltips together. */
  readonly group = input<string | null>(null);
  readonly chartEvent = output<{ type: string; params: unknown }>();
  /** The chart is drawn: from now on dispatch() reaches it. */
  readonly ready = output<void>();

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('chart');
  private readonly renderer = inject(ChartRenderer);
  protected readonly failed = signal(false);
  private handle?: ChartHandle;
  private drawn?: ChartOption;

  constructor() {
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      this.handle?.dispose();
    });
    // After the first render: the chart needs its element in the page, with a size
    afterNextRender(async () => {
      const option = this.option();
      let handle: ChartHandle;
      try {
        handle = await this.renderer.render(
          this.element().nativeElement,
          option,
          this.group() ?? undefined,
        );
      } catch {
        this.failed.set(!destroyed);
        return;
      }
      if (destroyed) {
        handle.dispose();
        return;
      }
      for (const type of this.events()) {
        handle.on(type, (params) => this.chartEvent.emit({ type, params }));
      }
      this.handle = handle;
      this.drawn = option;
      // The option may have changed while ECharts was loading
      this.redraw(this.option());
      this.ready.emit();
    });
    effect(() => {
      const option = this.option();
      untracked(() => this.redraw(option));
    });
  }

  /** Sends an action to the chart (select, clear a selection…); nothing before it is drawn. */
  dispatch(action: Record<string, unknown>): void {
    this.handle?.dispatchAction(action);
  }

  private redraw(option: ChartOption): void {
    if (this.handle && option !== this.drawn) {
      this.handle.setOption(option);
      this.drawn = option;
    }
  }
}
