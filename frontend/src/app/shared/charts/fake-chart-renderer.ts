import { ChartHandle, ChartOption } from './chart-renderer';

/**
 * Stands in for ChartRenderer in tests: jsdom has no canvas or layout, so it
 * records what would be drawn and lets a test fire the chart's events.
 */
export class FakeChartRenderer {
  /** Every option drawn, last one last (first render and updates). */
  readonly options: ChartOption[] = [];
  /** The group of each chart rendered, in order. */
  readonly groups: (string | undefined)[] = [];
  /** Each chart rendered, with its group and its options (first render and updates). */
  readonly charts: { group?: string; options: ChartOption[] }[] = [];
  /** Every action dispatched to a chart. */
  readonly actions: Record<string, unknown>[] = [];
  /** Where the pointer was put on any chart, in x values; null when taken away. */
  readonly pointers: (number | null)[] = [];
  /** Charts rendered and not yet disposed. */
  live = 0;

  private readonly handlers = new Map<string, ((params: unknown) => void)[]>();

  async render(_element: HTMLElement, option: ChartOption, group?: string): Promise<ChartHandle> {
    this.options.push(option);
    this.groups.push(group);
    const chart = { group, options: [option] };
    this.charts.push(chart);
    this.live++;
    return {
      setOption: (next) => {
        this.options.push(next);
        chart.options.push(next);
      },
      on: (event, handler) =>
        this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]),
      dispatchAction: (action) => this.actions.push(action),
      pointer: (x) => this.pointers.push(x),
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
