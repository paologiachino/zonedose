import { Injectable } from '@angular/core';
// Types only: they vanish from the bundle, ECharts itself is loaded on demand
import type { EChartsCoreOption } from 'echarts/core';

export type ChartOption = EChartsCoreOption;

/** A chart drawn in an element: what the components need of ECharts. */
export interface ChartHandle {
  setOption(option: ChartOption): void;
  on(event: string, handler: (params: unknown) => void): void;
  dispatchAction(action: Record<string, unknown>): void;
  dispose(): void;
}

/**
 * Draws ECharts charts. Behind a service so components can be tested without
 * a real chart (jsdom has no canvas), as TrackMapRenderer does for the map.
 * ECharts is imported in parts, and only when a page shows a chart, so the
 * other pages stay light.
 */
@Injectable({ providedIn: 'root' })
export class ChartRenderer {
  private core?: Promise<typeof import('echarts/core')>;

  async render(element: HTMLElement, option: ChartOption): Promise<ChartHandle> {
    const echarts = await this.load();
    const chart = echarts.init(element, undefined, { renderer: 'canvas' });
    chart.setOption(option);
    // The chart draws at the element's size: follow it when the page reflows
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(element);
    return {
      // notMerge: the option is always whole, nothing of the previous one stays
      setOption: (next) => chart.setOption(next, { notMerge: true }),
      on: (event, handler) => chart.on(event, handler),
      dispatchAction: (action) => chart.dispatchAction(action as { type: string }),
      dispose: () => {
        observer.disconnect();
        chart.dispose();
      },
    };
  }

  /** Loads ECharts once, with only the charts and components Zonedose uses. */
  private load(): Promise<typeof import('echarts/core')> {
    this.core ??= Promise.all([
      import('echarts/core'),
      import('echarts/charts'),
      import('echarts/components'),
      import('echarts/renderers'),
    ]).then(([core, charts, components, renderers]) => {
      core.use([
        charts.BarChart,
        charts.LineChart,
        components.GridComponent,
        components.TooltipComponent,
        components.BrushComponent,
        renderers.CanvasRenderer,
      ]);
      return core;
    });
    return this.core;
  }
}
