import { Injectable } from '@angular/core';
// Types only: they vanish from the bundle, ECharts itself is loaded on demand
import type { EChartsCoreOption } from 'echarts/core';

export type ChartOption = EChartsCoreOption;

/** A chart drawn in an element: what the components need of ECharts. */
export interface ChartHandle {
  setOption(option: ChartOption): void;
  on(event: string, handler: (params: unknown) => void): void;
  dispatchAction(action: Record<string, unknown>): void;
  /** Puts the pointer and the tooltip at an x value, as the mouse would, or takes them away (null). */
  pointer(x: number | null): void;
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
  private core?: Promise<typeof import('./echarts-setup')>;

  /**
   * Draws the option in the element. Charts given the same group move their
   * pointers and tooltips together, matched by x value.
   */
  async render(element: HTMLElement, option: ChartOption, group?: string): Promise<ChartHandle> {
    const echarts = await this.load();
    const chart = echarts.init(element, undefined, { renderer: 'canvas' });
    chart.setOption(option);
    if (group) {
      chart.group = group;
      echarts.connect(group);
    }
    // The chart draws at the element's size: follow it when the page reflows
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(element);
    return {
      // notMerge: the option is always whole, nothing of the previous one stays
      setOption: (next) => chart.setOption(next, { notMerge: true }),
      on: (event, handler) => chart.on(event, handler),
      dispatchAction: (action) => chart.dispatchAction(action as { type: string }),
      pointer: (x) =>
        chart.dispatchAction(
          x === null
            ? { type: 'updateAxisPointer', currTrigger: 'leave' }
            : {
                type: 'updateAxisPointer',
                currTrigger: 'mousemove',
                x: chart.convertToPixel({ xAxisIndex: 0 }, x),
                // Any height inside the plot: only the x counts
                y: chart.getHeight() / 2,
              },
        ),
      dispose: () => {
        observer.disconnect();
        chart.dispose();
      },
    };
  }

  /** Loads ECharts once, with only the charts and components Zonedose uses. */
  private load(): Promise<typeof import('./echarts-setup')> {
    this.core ??= this.importEcharts().catch((error: unknown) => {
      // A failed load (a deploy replaced the chunk, the network dropped) is
      // not kept: the next chart tries again
      this.core = undefined;
      throw error;
    });
    return this.core;
  }

  /** The dynamic import itself, apart so a test can make it fail. */
  private importEcharts(): Promise<typeof import('./echarts-setup')> {
    return import('./echarts-setup');
  }
}
