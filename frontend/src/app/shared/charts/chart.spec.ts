import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { Chart } from './chart';
import { ChartOption, ChartRenderer } from './chart-renderer';
import { FakeChartRenderer } from './fake-chart-renderer';

@Component({
  imports: [Chart],
  template: `
    @if (shown()) {
      <app-chart
        [option]="option()"
        label="Zone"
        [events]="['brushEnd']"
        (chartEvent)="received.push($event)"
        (ready)="readyCount = readyCount + 1"
      />
    }
  `,
})
class Host {
  readonly shown = signal(true);
  readonly option = signal<ChartOption>({ series: [{ type: 'bar', data: [1] }] });
  readonly received: { type: string; params: unknown }[] = [];
  readyCount = 0;
}

describe('Chart', () => {
  let fake: FakeChartRenderer;

  beforeEach(() => {
    fake = new FakeChartRenderer();
    TestBed.configureTestingModule({ providers: [{ provide: ChartRenderer, useValue: fake }] });
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return { fixture, host: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  it('draws the option in a labelled element and redraws when it changes', async () => {
    const { fixture, host, el } = await render();
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Zone');
    expect(fake.options.at(-1)).toEqual({ series: [{ type: 'bar', data: [1] }] });

    host.option.set({ series: [{ type: 'bar', data: [2] }] });
    await fixture.whenStable();
    expect(fake.options.at(-1)).toEqual({ series: [{ type: 'bar', data: [2] }] });
  });

  it('forwards only the events it was asked for', async () => {
    const { host } = await render();
    fake.fire('brushEnd', { areas: [] });
    fake.fire('click', {});
    expect(host.received).toEqual([{ type: 'brushEnd', params: { areas: [] } }]);
  });

  it('disposes the chart when destroyed', async () => {
    const { fixture, host } = await render();
    expect(fake.live).toBe(1);
    host.shown.set(false);
    await fixture.whenStable();
    expect(fake.live).toBe(0);
  });

  it('shows what the chart says when ECharts cannot be loaded', async () => {
    fake.render = () => Promise.reject(new Error('chunk 404'));
    const { el } = await render();
    expect(el.textContent).toContain('Zone');
  });

  it('says in words what a chart shows when it cannot be drawn, in muted text', async () => {
    fake.render = () => Promise.reject(new Error('chunk 404'));
    const { el } = await render();
    const words = el.querySelector('p')!;
    expect(words.classList).toContain('text-muted');
    expect(words.className).not.toMatch(/slate-/);
  });

  it('tells once when the chart is drawn, so actions can be sent to it', async () => {
    const { fixture, host } = await render();
    await fixture.whenStable();
    expect(host.readyCount).toBe(1);
  });

  it('joins no group unless given one', async () => {
    await render();
    expect(fake.groups).toEqual([undefined]);
  });

  it('joins the group it is given', async () => {
    TestBed.overrideTemplate(
      Host,
      `<app-chart [option]="option()" label="Zone" group="activity-1" />`,
    );
    await render();
    expect(fake.groups).toEqual(['activity-1']);
  });
});
