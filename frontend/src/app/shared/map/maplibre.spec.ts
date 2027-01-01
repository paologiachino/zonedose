import { mapGestures } from './maplibre';

describe('mapGestures', () => {
  afterEach(() => vi.unstubAllGlobals());
  const hover = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));

  it('zooms with the wheel alone where there is a pointer, and leaves the page to one finger', () => {
    hover(true);
    expect(mapGestures().cooperativeGestures).toBe(false);
    hover(false);
    expect(mapGestures().cooperativeGestures).toBe(true);
  });
});
