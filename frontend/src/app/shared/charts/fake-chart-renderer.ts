import { ChartHandle, ChartOption } from './chart-renderer';

/**
 * Stands in for ChartRenderer in tests: jsdom has no canvas or layout, so it
 * records what would be drawn and lets a test fire the chart's events.
 */
export class FakeChartRenderer {
  /** Every option drawn, last one last (first render and updates). */
  readonly options: ChartOption[] = [];
  /** Every action dispatched to a chart. */
  readonly actions: Record<string, unknown>[] = [];
  /** Charts rendered and not yet disposed. */
  live = 0;

  private readonly handlers = new Map<string, ((params: unknown) => void)[]>();

  async render(_element: HTMLElement, option: ChartOption): Promise<ChartHandle> {
    this.options.push(option);
    this.live++;
    return {
      setOption: (next) => this.options.push(next),
      on: (event, handler) =>
        this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]),
      dispatchAction: (action) => this.actions.push(action),
      dispose: () => {
        this.live--;
        this.handlers.clear();
      },
    };
  }

  /** Fires an event as ECharts would, to every chart listening for it. */
  fire(event: string, params: unknown): void {
    for (const handler of this.handlers.get(event) ?? []) {
      handler(params);
    }
  }
}
