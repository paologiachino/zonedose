import { OpenPhoto, PhotoFiles, refusePhoto } from './photo-files';

describe('PhotoFiles.reduce', () => {
  const drawn: { width: number; height: number; quality: number; from: number[] }[] = [];
  let bytes: (quality: number) => number;

  beforeEach(() => {
    drawn.length = 0;
    bytes = () => 1000;
    let from: number[] = [];
    // jsdom has no canvas
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: () => undefined,
      drawImage: (_image: unknown, ...args: number[]) => (from = args),
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      done,
      type,
      quality = 1,
    ) {
      expect(type).toBe('image/jpeg');
      drawn.push({ width: this.width, height: this.height, quality, from });
      const blob = new Blob(['x'], { type });
      Object.defineProperty(blob, 'size', { value: bytes(quality) });
      done(blob);
    });
  });

  afterEach(() => vi.restoreAllMocks());

  const photo = (width: number, height: number): OpenPhoto => ({
    url: 'data:,',
    width,
    height,
    image: document.createElement('img'),
  });

  it('makes a photo of a phone smaller, whole and with its proportions', async () => {
    await new PhotoFiles().reduce(photo(4000, 3000));
    expect(drawn).toEqual([
      { width: 1600, height: 1200, quality: 0.92, from: [0, 0, 4000, 3000, 0, 0, 1600, 1200] },
    ]);
    await new PhotoFiles().reduce(photo(1000, 5000));
    expect(drawn[1]).toMatchObject({ width: 320, height: 1600 });
  });

  it('does not make a small one larger, nor a side of nothing', async () => {
    await new PhotoFiles().reduce(photo(640, 480));
    await new PhotoFiles().reduce(photo(10000, 1));
    expect(drawn[0]).toMatchObject({ width: 640, height: 480 });
    expect(drawn[1]).toMatchObject({ width: 1600, height: 1 });
  });

  it('compresses more what the server would refuse', async () => {
    bytes = (quality) => (quality > 0.9 ? 3 : 1) * 1024 * 1024;
    const reduced = await new PhotoFiles().reduce(photo(4000, 3000));
    expect(reduced.size).toBe(1024 * 1024);
    expect(drawn.map((d) => d.quality)).toEqual([0.92, 0.75]);
  });
});

describe('refusePhoto', () => {
  const file = (type: string, size = 10) =>
    Object.defineProperty(new File(['x'], 'a', { type }), 'size', { value: size });

  it('takes photos only, of a size the browser can open', () => {
    expect(refusePhoto(file('image/webp'))).toBeNull();
    expect(refusePhoto(file('image/svg+xml'))).toContain('JPEG');
    expect(refusePhoto(file('image/jpeg', 21 * 1024 * 1024))).toContain('20 MB');
  });
});
