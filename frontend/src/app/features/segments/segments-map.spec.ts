import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CORAL, NAVY, WHITE } from '../../shared/charts/palette';
import { NAME_LINK } from '../../shared/ui/ui-classes';
import { settle } from '../../../testing/settle';
import { MapSegment, SegmentsMap, segmentsMapLayers, SegmentsMapRenderer } from './segments-map';

const RIDE: MapSegment = {
  id: 7,
  sport: 'cycling',
  proposed: false,
  name: 'Salita_del_colle_sintetica_con_un_nome_lunghissimo_senza_spazi',
  detail: '3,2 km · 6 %',
  coordinates: [
    [7.6, 45.0],
    [7.61, 45.01],
  ],
};
const HIKE: MapSegment = { ...RIDE, id: 8, sport: 'hiking', proposed: true, name: 'Sentiero' };

describe('segmentsMapLayers', () => {
  const layers = segmentsMapLayers();
  const layer = (id: string) =>
    layers.find((l) => l.id === id) as unknown as {
      paint: Record<string, unknown>;
    };
  const index = (id: string) => layers.findIndex((l) => l.id === id);

  it('draws every segment coral and the selected one navy on top', () => {
    expect(layer('segments').paint['line-color']).toBe(CORAL);
    expect(layer('proposals').paint['line-color']).toBe(CORAL);
    expect(layer('selected').paint['line-color']).toBe(NAVY);
    expect(layer('selected').paint['line-width']).toBe(5);
    expect(index('selected')).toBeGreaterThan(index('segments'));
    expect(index('selected')).toBeGreaterThan(index('proposals'));
    expect(layer('outline').paint['line-color']).toBe(WHITE);
    expect(JSON.stringify(layers)).not.toContain('"color"]');
  });

  it('starts are white with a navy ring', () => {
    expect(layer('starts').paint['circle-color']).toBe(WHITE);
    expect(layer('starts').paint['circle-stroke-color']).toBe(NAVY);
  });

  it('keeps proposals dashed', () => {
    expect(layer('proposals').paint['line-dasharray']).toBeDefined();
  });
});

describe('SegmentsMap', () => {
  let fixture: ComponentFixture<SegmentsMap>;
  let pick: (id: number | null) => void;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim();

  async function open(segments: MapSegment[]): Promise<void> {
    const renderer: Pick<SegmentsMapRenderer, 'render'> = {
      render: async (_element, onPick) => {
        pick = onPick;
        return {
          setStyle: async () => true,
          show: () => undefined,
          center: () => undefined,
          goTo: () => undefined,
          select: () => undefined,
          remove: () => undefined,
        };
      },
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: SegmentsMapRenderer, useValue: renderer }],
    });
    fixture = TestBed.createComponent(SegmentsMap);
    fixture.componentRef.setInput('segments', segments);
    await settle(fixture);
  }

  it('has no legend by sport, only segment and proposal when there are proposals', async () => {
    await open([RIDE, HIKE]);
    const items = [...el().querySelectorAll('ul[aria-label="Legenda"] li')].map(text);
    expect(items).toEqual(['Segmento', 'Proposta']);
    expect(text(el().querySelector('ul'))).not.toContain('Ciclismo');
  });

  it('has no legend without proposals', async () => {
    await open([RIDE]);
    expect(el().querySelector('ul[aria-label="Legenda"]')).toBeNull();
  });

  it('sits in a rounded hairline frame with no old colours', async () => {
    await open([RIDE]);
    const frame = el().firstElementChild as HTMLElement;
    expect(frame.classList).toContain('rounded-2xl');
    expect(frame.classList).toContain('border-hairline');
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });

  it('names a picked segment with a name link that wraps', async () => {
    await open([RIDE]);
    pick(7);
    await settle(fixture);
    const link = el().querySelector('a[href="/segments/7"]') as HTMLElement;
    for (const name of NAME_LINK.split(' ')) {
      expect(link.classList).toContain(name);
    }
    expect(link.classList).toContain('wrap-anywhere');
    const line = link.nextElementSibling as HTMLElement;
    expect(line.classList).toContain('text-muted');
    expect(text(line)).toContain('Ciclismo');
  });
});
