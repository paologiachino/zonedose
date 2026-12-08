import { TestBed } from '@angular/core/testing';

import { TrackMap, TrackMapHandle, TrackMapRenderer, trackView } from './track-map';

const COORDINATES: [number, number][] = [
  [7.68, 45.07],
  [7.69, 45.08],
];

/** A renderer whose result the test decides, and when. */
function fakeRenderer() {
  let resolve!: (handle: TrackMapHandle | null) => void;
  let reject!: (error: Error) => void;
  const result = new Promise<TrackMapHandle | null>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  const handle = { remove: vi.fn() };
  const render = vi.fn<TrackMapRenderer['render']>(() => result);
  return {
    render,
    handle,
    resolve: (value: TrackMapHandle | null) => resolve(value),
    reject: (error: Error) => reject(error),
  };
}

/** Lets the component receive the renderer's result, then render. */
async function settle(fixture: { whenStable(): Promise<unknown> }) {
  await new Promise((r) => setTimeout(r));
  await fixture.whenStable();
}

describe('TrackMap', () => {
  let renderer: ReturnType<typeof fakeRenderer>;

  beforeEach(() => {
    renderer = fakeRenderer();
    TestBed.configureTestingModule({
      providers: [{ provide: TrackMapRenderer, useValue: { render: renderer.render } }],
    });
  });

  async function create() {
    const fixture = TestBed.createComponent(TrackMap);
    fixture.componentRef.setInput('coordinates', COORDINATES);
    await fixture.whenStable();
    return fixture;
  }

  it('draws the coordinates it is given', async () => {
    const fixture = await create();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    const [element, coordinates] = renderer.render.mock.calls[0];
    expect(element).toBe(fixture.nativeElement.querySelector('[role="img"]'));
    expect(coordinates).toEqual(COORDINATES);
  });

  it('says when the map cannot be shown', async () => {
    const fixture = await create();
    renderer.resolve(null);
    await settle(fixture);
    expect(fixture.nativeElement.textContent).toContain(
      'Il browser non riesce a mostrare la mappa (WebGL non disponibile).',
    );
  });

  it('says when the map could not be loaded', async () => {
    const fixture = await create();
    renderer.reject(new Error('chunk failed'));
    await settle(fixture);
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Non è stato possibile caricare la mappa.');
    expect(text).not.toContain('WebGL');
  });

  it('removes the map when destroyed', async () => {
    const fixture = await create();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    fixture.destroy();
    expect(renderer.handle.remove).toHaveBeenCalledTimes(1);
  });

  it('removes a map that arrives after the component is destroyed', async () => {
    const fixture = await create();
    fixture.destroy();
    renderer.resolve(renderer.handle);
    await new Promise((r) => setTimeout(r));
    expect(renderer.handle.remove).toHaveBeenCalledTimes(1);
  });
});

describe('trackView', () => {
  it('fits the extent of the track', () => {
    expect(
      trackView([
        [7.7, 45.0],
        [7.6, 45.1],
        [7.65, 45.05],
      ]),
    ).toEqual({
      bounds: [
        [7.6, 45.0],
        [7.7, 45.1],
      ],
    });
  });

  it('centres on a track of one point', () => {
    expect(
      trackView([
        [7.68, 45.07],
        [7.68, 45.07],
      ]),
    ).toEqual({ center: [7.68, 45.07] });
  });
});
