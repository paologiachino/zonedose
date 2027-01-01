import { pixelOf, Terrain, terrarium } from './terrain';

class FakeTiles extends Terrain {
  readonly asked: string[] = [];
  broken = false;

  protected override async pixels(url: string): Promise<Uint8ClampedArray> {
    this.asked.push(url);
    if (this.broken) {
      throw new Error('offline');
    }
    const data = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data.set([137, 164, 128, 255], i);
    }
    return data;
  }
}

describe('Terrain', () => {
  it('reads metres from the colours', () => {
    expect(terrarium(128, 0, 0)).toBe(0);
    expect(terrarium(137, 164, 128)).toBe(2468.5);
  });

  it('knows the tile of a place, also at the edges of the map', () => {
    expect(pixelOf([0, 0])).toEqual({ x: 4096, y: 4096, px: 0, py: 0 });
    expect(pixelOf([7.32, 45.737])).toMatchObject({ x: 4262, y: 2922 });
    expect(pixelOf([180, -90])).toEqual({ x: 8191, y: 8191, px: 255, py: 255 });
    expect(pixelOf([-180, 90])).toEqual({ x: 0, y: 0, px: 0, py: 0 });
  });

  it('asks each tile once', async () => {
    const terrain = new FakeTiles();
    const near: [number, number][] = [
      [7.32, 45.737],
      [7.321, 45.737],
      [7.32, 45.737],
    ];
    expect(await terrain.elevations(near)).toEqual([2468.5, 2468.5, 2468.5]);
    await terrain.elevations(near);
    expect(terrain.asked).toHaveLength(1);
    expect(terrain.asked[0]).toMatch(/\/terrarium\/13\/\d+\/\d+\.png$/);
  });

  it('has no altitude where a tile does not load, and tries it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const terrain = new FakeTiles();
    terrain.broken = true;
    expect(await terrain.elevations([[7.32, 45.737]])).toEqual([null]);
    terrain.broken = false;
    expect(await terrain.elevations([[7.32, 45.737]])).toEqual([2468.5]);
  });
});
