import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { ChartRenderer } from './chart-renderer';

describe('ChartRenderer', () => {
  it('tries loading ECharts again after a failed load', async () => {
    const renderer = TestBed.inject(ChartRenderer);
    const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() };
    // A deploy replaced the chunk: the first load fails, the next one works
    const load = vi
      .spyOn(renderer as unknown as { importEcharts: () => Promise<unknown> }, 'importEcharts')
      .mockRejectedValueOnce(new Error('chunk 404'))
      .mockResolvedValue({ init: () => chart });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const element = document.createElement('div');

    await expect(renderer.render(element, {})).rejects.toThrow('chunk 404');
    await renderer.render(element, { series: [] });

    expect(load).toHaveBeenCalledTimes(2);
    expect(chart.setOption).toHaveBeenCalledWith({ series: [] });
    vi.unstubAllGlobals();
  });

  it('connects the charts of a group, and only then', async () => {
    const renderer = TestBed.inject(ChartRenderer);
    const charts: { group?: string }[] = [];
    const connect = vi.fn();
    vi.spyOn(
      renderer as unknown as { importEcharts: () => Promise<unknown> },
      'importEcharts',
    ).mockResolvedValue({
      init: () => {
        const chart = { setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() } as {
          group?: string;
        };
        charts.push(chart);
        return chart;
      },
      connect,
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const element = document.createElement('div');

    await renderer.render(element, {});
    expect(connect).not.toHaveBeenCalled();
    await renderer.render(element, {}, 'g');
    expect(charts[1].group).toBe('g');
    expect(connect).toHaveBeenCalledWith('g');
    vi.unstubAllGlobals();
  });
});
