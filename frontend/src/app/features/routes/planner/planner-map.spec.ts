import { Component, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../../testing/settle';
import { MapStyleChoice } from '../../../shared/map/map-styles';
import type { Place } from './drawing';
import {
  plannerLayers,
  PlannerMap,
  PlannerMapEvents,
  PlannerMapHandle,
  PlannerMapRenderer,
  PlannerView,
  wayOut,
} from './planner-map';

const LINE: [number, number][] = [
  [7.3, 45.7],
  [7.31, 45.7],
  [7.32, 45.7],
];

@Component({
  imports: [PlannerMap],
  template: `<app-planner-map
    [view]="view()"
    [line]="line"
    [position]="position()"
    (hover)="hovered.push($event)"
    (moved)="moved.push($event.index)"
  />`,
})
class Host {
  readonly line = LINE;
  readonly view = signal<PlannerView>({ points: [], legs: [], back: [], open: null });
  readonly position = signal<number | null>(null);
  readonly hovered: (number | null)[] = [];
  readonly moved: number[] = [];
  readonly map = viewChild.required(PlannerMap);
}

describe('PlannerMap', () => {
  let render: () => Promise<PlannerMapHandle | null>;
  let events: PlannerMapEvents;
  let handle: PlannerMapHandle;
  let fixture: ComponentFixture<Host>;
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(() => {
    localStorage.clear();
    handle = {
      show: vi.fn(),
      segments: vi.fn(),
      places: vi.fn(),
      pois: vi.fn(),
      position: vi.fn(),
      setStyle: vi.fn(async () => true),
      fit: vi.fn(),
      uncover: vi.fn(),
      centre: vi.fn(),
      here: vi.fn(),
      remove: vi.fn(),
    };
    render = async () => handle;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PlannerMapRenderer,
          useValue: {
            render: (_element: HTMLElement, e: PlannerMapEvents) => {
              events = e;
              return render();
            },
          },
        },
      ],
    });
  });

  const open = async () => {
    fixture = TestBed.createComponent(Host);
    await settle(fixture);
    await settle(fixture);
  };

  it('draws again at every change, and goes away with the page', async () => {
    await open();
    const next: PlannerView = {
      points: [{ id: 1, lon: 7.3, lat: 45.7, straight: false }],
      legs: [],
      back: [],
      open: null,
    };
    fixture.componentInstance.view.set(next);
    await settle(fixture);
    expect(handle.show).toHaveBeenLastCalledWith(next);
    fixture.destroy();
    expect(handle.remove).toHaveBeenCalledOnce();
  });

  it('says once which place of the line is under the pointer', async () => {
    await open();
    const near = (lon: number): Place => [lon, 45.70001];
    events.hover(near(7.31));
    events.hover(near(7.31001));
    events.hover(near(7.32));
    events.hover(null);
    expect(fixture.componentInstance.hovered).toEqual([1, 2, null]);
  });

  it('marks the place pointed at on the profile', async () => {
    await open();
    fixture.componentInstance.position.set(1);
    await settle(fixture);
    expect(handle.position).toHaveBeenLastCalledWith(LINE[1]);
    fixture.componentInstance.position.set(null);
    await settle(fixture);
    expect(handle.position).toHaveBeenLastCalledWith(null);
  });

  it('says so when the map cannot be shown', async () => {
    render = async () => null;
    await open();
    expect(text()).toContain('WebGL non disponibile');
  });

  it('says so when the map cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render = () => Promise.reject(new Error('offline'));
    await open();
    expect(text()).toContain('Non è stato possibile caricare la mappa.');
  });

  it('changes the map under the drawing', async () => {
    await open();
    TestBed.inject(MapStyleChoice).chosen.set('topo');
    await settle(fixture);
    expect(handle.setStyle).toHaveBeenLastCalledWith('topo');
  });

  it('has the route over the segments, and its marks over everything', () => {
    expect(plannerLayers().map((l) => l.id)).toEqual([
      'segments',
      'outline',
      'ways',
      'back',
      'waiting',
      'missing',
      'here-halo',
      'here',
      'position',
    ]);
  });

  it('moves only as far as it takes to bring a place out of the boxes', () => {
    const size = { width: 1000, height: 600 };
    const margins = { top: 60, right: 50, bottom: 200, left: 300 };
    expect(wayOut({ x: 500, y: 300 }, size, margins)).toEqual([0, 0]);
    expect(wayOut({ x: 100, y: 500 }, size, margins)).toEqual([-200, 100]);
    expect(wayOut({ x: 980, y: 10 }, size, margins)).toEqual([30, -50]);
    // The boxes leave no room at all
    expect(wayOut({ x: 100, y: 300 }, { width: 320, height: 600 }, margins)).toEqual([0, 0]);
  });
});
