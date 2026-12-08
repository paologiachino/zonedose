import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TrackRange } from './elevation';
import { TrackMap, TrackMapHandle, TrackMapRenderer } from './track-map';

@Component({
  imports: [TrackMap],
  template: `
    @if (shown()) {
      <app-track-map [coordinates]="coordinates" [highlight]="range()" [position]="index()" />
    }
  `,
})
class Host {
  readonly shown = signal(true);
  readonly coordinates: [number, number][] = [
    [7.68, 45.07],
    [7.681, 45.07],
    [7.682, 45.07],
    [7.683, 45.07],
    [7.684, 45.07],
    [7.685, 45.07],
  ];
  readonly range = signal<TrackRange | null>(null);
  readonly index = signal<number | null>(null);
}

/** Records what the map would draw; the map is ready when the test says so. */
class FakeMap {
  readonly highlights: (TrackRange | null)[] = [];
  readonly positions: (number | null)[] = [];
  removed = false;
  ready!: () => void;

  async render(): Promise<TrackMapHandle> {
    await new Promise<void>((resolve) => (this.ready = resolve));
    return {
      highlight: (range) => this.highlights.push(range),
      position: (index) => this.positions.push(index),
      remove: () => (this.removed = true),
    };
  }
}

describe('TrackMap', () => {
  let map: FakeMap;

  beforeEach(() => {
    map = new FakeMap();
    TestBed.configureTestingModule({ providers: [{ provide: TrackMapRenderer, useValue: map }] });
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return { fixture, host: fixture.componentInstance };
  }

  async function mapReady(fixture: { whenStable(): Promise<unknown> }): Promise<void> {
    map.ready();
    await fixture.whenStable();
    // the render promise resolves after the component's await
    await new Promise((resolve) => setTimeout(resolve));
  }

  it('draws a highlight given before the map was ready', async () => {
    const { fixture, host } = await render();
    host.range.set({ from: 2, to: 5 });
    await fixture.whenStable();
    await mapReady(fixture);
    expect(map.highlights.at(-1)).toEqual({ from: 2, to: 5 });
  });

  it('follows the highlight and the position, and clears them', async () => {
    const { fixture, host } = await render();
    await mapReady(fixture);
    host.range.set({ from: 1, to: 3 });
    host.index.set(2);
    await fixture.whenStable();
    expect(map.highlights.at(-1)).toEqual({ from: 1, to: 3 });
    expect(map.positions.at(-1)).toBe(2);

    host.range.set(null);
    host.index.set(null);
    await fixture.whenStable();
    expect(map.highlights.at(-1)).toBeNull();
    expect(map.positions.at(-1)).toBeNull();
  });

  it('removes the map when destroyed', async () => {
    const { fixture, host } = await render();
    await mapReady(fixture);
    host.shown.set(false);
    await fixture.whenStable();
    expect(map.removed).toBe(true);
  });
});
