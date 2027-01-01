import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { SEARCH_DELAY_MS } from '../../shared/search';
import { poi } from '../../../testing/poi';
import { proposal, segment } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { Poi, PoiService } from '../poi/poi.service';
import { ListedSegment } from './segments.service';
import { MapSegment, SegmentsMapRenderer } from './segments-map';
import { Segments } from './segments';

const RIDE = segment();
const HIKE = segment({
  id: 8,
  sport: 'hiking',
  name: 'Synthetic trail',
  passes: 0,
  best_s: null,
  last_pass_at: null,
});

describe('Segments', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;
  /** What the map was last asked to show. */
  let drawn: readonly MapSegment[];
  /** What the map was asked to bring into view. */
  let centered: number[];
  let sought: (readonly [number, number])[];
  let homes: Poi[];
  let pick: (id: number | null) => void;

  beforeEach(() => {
    drawn = [];
    centered = [];
    sought = [];
    homes = [];
    const renderer: Pick<SegmentsMapRenderer, 'render'> = {
      render: async (_element, onPick) => {
        pick = onPick;
        return {
          setStyle: async () => true,
          show: (lines) => (drawn = lines),
          center: (id) => centered.push(id),
          goTo: (at) => sought.push(at),
          select: () => undefined,
          remove: () => undefined,
        };
      },
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'segments', component: Segments }], withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SegmentsMapRenderer, useValue: renderer },
        { provide: PoiService, useValue: { mine: async () => homes } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const el = () => harness.routeNativeElement as HTMLElement;
  const rows = () => [...el().querySelectorAll<HTMLAnchorElement>('ul[aria-label="Segmenti"] a')];
  const ids = () => rows().map((r) => Number(r.getAttribute('href')!.split('/').pop()));
  const chip = (text: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  const PROPOSED = '/api/garmin/segments?status=proposed';
  const cards = () => [...el().querySelectorAll<HTMLElement>('app-proposal-answer')];
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
  const press = (card: HTMLElement, label: string) =>
    [...card.querySelectorAll('button')].find((b) => text(b) === label)!.click();

  async function open(
    list: ListedSegment[],
    url = '/segments',
    proposals: ListedSegment[] = [],
  ): Promise<void> {
    harness = await RouterTestingHarness.create(url);
    backend.expectOne('/api/garmin/segments').flush(list);
    backend.expectOne(PROPOSED).flush(proposals);
    await settle(harness.fixture);
  }

  it('lists each segment with its figures and a link', async () => {
    await open([RIDE]);
    const [row] = rows();
    expect(row.getAttribute('href')).toBe('/segments/7');
    const text = row.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Synthetic climb');
    expect(text).toContain('Ciclismo');
    expect(text).toContain('3,20 km');
    expect(text).toContain('6,1%');
    expect(text).toContain('200 m');
    expect(text).toContain('2 passaggi');
    expect(text).toContain('11:42');
    // One sport: nothing to filter
    expect(chip('Tutti')).toBeUndefined();
  });

  it('centres the map on a segment, or on a proposal, from its button', async () => {
    const nowhere = segment({ id: 9, name: 'Without a line', coordinates: [] });
    await open([RIDE, HIKE, nowhere], '/segments?proposals=1', [proposal()]);
    const buttons = [
      ...el().querySelectorAll<HTMLButtonElement>('button[aria-label^="Centra sulla mappa"]'),
    ];
    // One each, but for the one the map does not have
    expect(buttons).toHaveLength(3);
    const trail = buttons.find((b) => b.ariaLabel?.endsWith('Synthetic trail'))!;
    trail.click();
    await settle(harness.fixture);
    expect(centered).toEqual([8]);
    // Its card opens, as with a click on its line; the page stays
    expect(el().querySelector('app-segments-map a')?.getAttribute('href')).toBe('/segments/8');
    expect(TestBed.inject(Router).url).toBe('/segments?proposals=1');

    buttons[0].click();
    expect(centered).toEqual([8, 20]);
  });

  it('has the button to the home, which asks for nothing else', async () => {
    homes = [poi({ kind: 'home', lon: 7.4, lat: 45.6 })];
    await open([RIDE]);
    el().querySelector<HTMLButtonElement>('button[aria-label="Vai a Casa"]')!.click();
    expect(sought).toEqual([[7.4, 45.6]]);
  });

  it('says when a segment has no pass', async () => {
    await open([HIKE]);
    expect(rows()[0].textContent).toContain('Nessun passaggio');
  });

  it('filters by sport and keeps the choice in the address', async () => {
    await open([RIDE, HIKE]);
    expect(rows()).toHaveLength(2);
    chip('Escursionismo')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments?sport=hiking');
    expect(rows().map((r) => r.getAttribute('href'))).toEqual(['/segments/8']);
    expect(chip('Escursionismo')!.getAttribute('aria-pressed')).toBe('true');
    chip('Tutti')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments');
    expect(rows()).toHaveLength(2);
  });

  it('ignores a sport in the address that has no segments', async () => {
    await open([RIDE], '/segments?sport=hiking');
    expect(rows()).toHaveLength(1);
  });

  it('explains how to create one when there are none', async () => {
    await open([]);
    expect(el().textContent).toContain('Crea segmento');
    expect(el().querySelector('a[href="/activities"]')).not.toBeNull();
  });

  it('leaves the proposals off until asked, with how many there are', async () => {
    await open([RIDE], '/segments', [proposal(), proposal({ id: 21 })]);
    const toggle = chip('Proposte')!;
    expect(text(toggle)).toBe('Proposte 2');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(cards()).toHaveLength(0);
    expect(drawn.map((d) => d.id)).toEqual([7]);

    toggle.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments?proposals=1');
    expect(chip('Proposte')!.getAttribute('aria-pressed')).toBe('true');
    expect(cards()).toHaveLength(2);
    expect(drawn.map((d) => [d.id, d.proposed])).toEqual([
      [7, false],
      [20, true],
      [21, true],
    ]);

    chip('Proposte')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments');
    expect(cards()).toHaveLength(0);
  });

  it('points to the proposals when there is nothing else', async () => {
    await open([], '/segments', [proposal()]);
    expect(el().textContent).toContain('Non hai ancora segmenti');
    expect(el().textContent).toContain('Zonedose ti propone 1 tratto');
    expect(chip('Proposte')).toBeDefined();
  });

  const DESCENT = segment({ id: 9, average_grade: -5, length_m: 900, passes: 5 });
  const FLAT = segment({ id: 10, kind: 'flat', average_grade: 0.1, length_m: 6000, passes: 3 });

  it('filters by type, together with the sport, the list, the proposals and the map', async () => {
    await open([RIDE, HIKE, DESCENT, FLAT], '/segments?proposals=1', [
      proposal(),
      proposal({ id: 21, kind: 'flat', average_grade: 0 }),
    ]);
    const types = () =>
      [...el().querySelectorAll('[role=group][aria-label="Tipo"] button')].map(text);
    expect(types()).toEqual(['Tutti 6', 'Salita 3', 'Discesa 1', 'Pianura 2']);
    expect(text(rows()[2])).toContain('Discesa');

    chip('Pianura')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments?proposals=1&type=flat');
    expect(ids()).toEqual([10]);
    expect(cards()).toHaveLength(1);
    expect(drawn.map((d) => d.id)).toEqual([10, 21]);

    // No flat hike: the type goes back to all
    chip('Escursionismo')!.click();
    await settle(harness.fixture);
    expect(ids()).toEqual([8]);
    expect(cards()).toHaveLength(0);
  });

  it('sorts by passes or length, the other way round at the second press', async () => {
    await open([RIDE, DESCENT, FLAT]);
    expect(ids()).toEqual([7, 9, 10]);
    expect(chip('Più recenti')!.getAttribute('aria-pressed')).toBe('true');

    chip('Passaggi')!.click();
    await settle(harness.fixture);
    expect(ids()).toEqual([9, 10, 7]);
    expect(TestBed.inject(Router).url).toBe('/segments?sort=passes');
    chip('Passaggi')!.click();
    await settle(harness.fixture);
    expect(ids()).toEqual([7, 10, 9]);
    expect(chip('Passaggi')!.getAttribute('aria-label')).toBe('Passaggi, dal minore');

    chip('Distanza')!.click();
    await settle(harness.fixture);
    expect(ids()).toEqual([10, 7, 9]);
    chip('Più recenti')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments');
    expect(ids()).toEqual([7, 9, 10]);
  });

  const box = () => el().querySelector<HTMLInputElement>('input[type="search"]');
  const found = () => text(el().querySelector('[data-testid="found"]'));
  async function type(words: string): Promise<void> {
    box()!.value = words;
    box()!.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DELAY_MS + 50));
    await settle(harness.fixture);
  }

  it('searches the names, for the list and the map, and keeps the words in the address', async () => {
    await open([RIDE, HIKE]);
    expect(found()).toBe('');
    await type('TRAIL');
    expect(ids()).toEqual([8]);
    expect(drawn.map((d) => d.id)).toEqual([8]);
    expect(found()).toBe('1 trovato');
    expect(TestBed.inject(Router).url).toBe('/segments?q=TRAIL');

    await type('synthetic');
    expect(ids()).toEqual([7, 8]);
    expect(found()).toBe('2 trovati');

    await type('');
    expect(TestBed.inject(Router).url).toBe('/segments');
    expect(found()).toBe('');
  });

  it('opens with the words of the address', async () => {
    await open([RIDE, HIKE], '/segments?q=trail');
    expect(box()!.value).toBe('trail');
    expect(ids()).toEqual([8]);
  });

  it('searches within the filters chosen, which count what was found', async () => {
    await open([RIDE, HIKE, DESCENT], '/segments?sport=hiking&q=climb');
    expect(text(chip('Tutti'))).toBe('Tutti 2');
    expect(text(chip('Ciclismo'))).toBe('Ciclismo 2');
    // Still the one chosen, although nothing in it was found
    expect(text(chip('Escursionismo'))).toBe('Escursionismo 0');
    expect(chip('Escursionismo')!.getAttribute('aria-pressed')).toBe('true');
    expect(rows()).toHaveLength(0);
    expect(found()).toBe('Nessun segmento trovato con questi filtri');
    // Drawing a new map at every other word would be slow
    expect(el().querySelector('app-segments-map')).not.toBeNull();
    expect(drawn).toEqual([]);

    chip('Ciclismo')!.click();
    await settle(harness.fixture);
    expect(ids()).toEqual([7, 9]);
    expect(TestBed.inject(Router).url).toBe('/segments?sport=cycling&q=climb');
  });

  it('searches the proposals by the title they show', async () => {
    await open([RIDE], '/segments?proposals=1&q=piano', [
      proposal(),
      proposal({ id: 21, kind: 'flat' }),
    ]);
    expect(drawn.map((d) => d.id)).toEqual([21]);
    expect(cards()).toHaveLength(1);
    expect(found()).toBe('1 trovato');
  });

  it('says when nothing is found', async () => {
    await open([RIDE, HIKE], '/segments?q=nowhere');
    expect(found()).toBe('Nessun segmento trovato');
    expect(el().textContent).not.toContain('Non hai ancora segmenti');
  });

  it('has no search for a single segment', async () => {
    await open([RIDE]);
    expect(box()).toBeNull();
  });

  it('says what a segment picked on the map is, and opens it', async () => {
    await open([RIDE, HIKE]);
    const map = el().querySelector('app-segments-map')!;
    // One colour for every sport: no legend without proposals
    expect(map.querySelector('[aria-label="Legenda"]')).toBeNull();
    pick(7);
    await settle(harness.fixture);
    const link = map.querySelector('a[href="/segments/7"]')!;
    expect(text(link)).toContain('Synthetic climb');
    expect(text(map)).toContain('3,2 km');
    expect(text(map)).toContain('Salita');

    // Filtered out of the map: no longer described
    chip('Escursionismo')!.click();
    await settle(harness.fixture);
    expect(map.querySelector('a')).toBeNull();
  });

  it('shows the proposals above the segments', async () => {
    const flat = proposal({ id: 21, kind: 'flat', length_m: 4000, average_grade: 0.2, gain_m: 8 });
    await open([RIDE], '/segments?proposals=1', [proposal(), flat]);
    const [climb, plain] = [...el().querySelectorAll('section li')].map(text);
    expect(climb).toContain('Salita di 3,2 km');
    expect(climb).toContain('6,1%');
    expect(climb).toContain('D+ 200 m');
    expect(climb).toContain('7 passaggi');
    expect(climb).toContain('migliore 11:42');
    expect(plain).toContain('Tratto in piano di 4 km');
    expect(cards().map((c) => c.querySelector('input')?.value)).toEqual([
      'Salita di 3,2 km al 6%',
      'Tratto in piano di 4 km',
    ]);
    expect(el().querySelector('section a[href="/segments/20"]')).not.toBeNull();
  });

  it('turns a proposal into a segment with the name typed', async () => {
    await open([RIDE], '/segments?proposals=1', [proposal(), proposal({ id: 21 })]);
    const typing = cards()[1].querySelector('input')!;
    typing.value = 'Half typed';
    typing.dispatchEvent(new Event('input'));
    const input = cards()[0].querySelector('input')!;
    input.value = '  Synthetic pass ';
    input.dispatchEvent(new Event('input'));
    press(cards()[0], 'Crea segmento');
    const request = backend.expectOne('/api/garmin/segments/20');
    expect(request.request.body).toEqual({ status: 'confirmed', name: 'Synthetic pass' });
    request.flush(segment({ id: 20, name: 'Synthetic pass', kind: 'climb' }));
    await settle(harness.fixture);
    // One more takes its place
    backend.expectOne(PROPOSED).flush([proposal({ id: 21 }), proposal({ id: 22 })]);
    await settle(harness.fixture);

    expect(cards()).toHaveLength(2);
    expect(cards()[0].querySelector('input')?.value).toBe('Half typed');
    expect(text(el().querySelector('[role=status]'))).toContain('Synthetic pass');
    expect(ids()).toContain(20);
    expect(drawn.find((d) => d.id === 20)?.proposed).toBe(false);
    expect(document.activeElement?.textContent).toContain('Proposti');
  });

  it('dismisses a proposal', async () => {
    await open([], '/segments?proposals=1', [proposal()]);
    expect(el().textContent).not.toContain('Non hai ancora segmenti');
    press(cards()[0], 'Non mi interessa');
    const request = backend.expectOne('/api/garmin/segments/20');
    expect(request.request.body).toEqual({ status: 'dismissed' });
    request.flush(null);
    await settle(harness.fixture);
    backend.expectOne(PROPOSED).flush([]);
    await settle(harness.fixture);
    expect(cards()).toHaveLength(0);
    expect(el().textContent).toContain('Non hai ancora segmenti');
  });

  it('keeps a proposal whose answer failed', async () => {
    await open([], '/segments?proposals=1', [proposal()]);
    press(cards()[0], 'Crea segmento');
    backend
      .expectOne('/api/garmin/segments/20')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(harness.fixture);
    expect(text(cards()[0].querySelector('[role=alert]'))).toContain('Non è stato possibile');
    expect(cards()[0].querySelector('button')?.disabled).toBe(false);
  });

  it('shows the segments even without the proposals', async () => {
    harness = await RouterTestingHarness.create('/segments');
    backend.expectOne('/api/garmin/segments').flush([RIDE]);
    backend.expectOne(PROPOSED).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(harness.fixture);
    expect(rows()).toHaveLength(1);
    expect(el().querySelector('[role=alert]')).toBeNull();
  });

  it('says when the list cannot be read', async () => {
    harness = await RouterTestingHarness.create('/segments');
    backend
      .expectOne('/api/garmin/segments')
      .flush(null, { status: 500, statusText: 'Server Error' });
    backend.expectOne(PROPOSED).flush([]);
    await settle(harness.fixture);
    expect(el().querySelector('[role=alert]')?.textContent).toContain(
      'Non è stato possibile caricare',
    );
    expect(el().textContent).not.toContain('Crea segmento');
  });

  describe('look', () => {
    const OLD = /slate-|indigo-|emerald-|red-|gray-|sky-|lime-/;

    it('puts the filters in one card with shared chips', async () => {
      await open([RIDE, HIKE, DESCENT], '/segments?sport=hiking', [proposal()]);
      const card = el().querySelector('app-card')!;
      for (const piece of [
        'input[type="search"]',
        'app-chip-group[label="Sport"]',
        '[aria-label="Ordine"]',
      ]) {
        expect(card.querySelector(piece)).not.toBeNull();
      }
      expect([...card.querySelectorAll('button')].some((b) => text(b) === 'Proposte 1')).toBe(true);
      const hiking = chip('Escursionismo')!;
      expect(hiking.classList).toContain('bg-navy');
      expect(hiking.getAttribute('aria-pressed')).toBe('true');
      expect(text(hiking)).toBe('Escursionismo 1');
      expect(box()!.classList).toContain('bg-paper');
      // Never narrower than 12rem, also when the result sits beside it on a phone
      expect(box()!.classList).toContain('min-w-48');
      expect(el().querySelector('label[for="segment-search"]')?.classList).toContain('font-bold');
    });

    it('has terrain chips in the same card', async () => {
      await open([RIDE, DESCENT]);
      const tipo = el().querySelector('app-card app-chip-group[label="Tipo"]');
      expect(tipo).not.toBeNull();
      expect(tipo!.querySelector('app-terrain-icon')).not.toBeNull();
    });

    it('sorts with chips that keep their arrow', async () => {
      await open([RIDE, DESCENT, FLAT], '/segments', [proposal()]);
      chip('Passaggi')!.click();
      await settle(harness.fixture);
      expect(chip('Passaggi')!.classList).toContain('bg-navy');
      expect(text(chip('Passaggi'))).toBe('Passaggi ↓');
      expect(chip('Distanza')!.classList).toContain('border-line');
      expect(chip('Proposte')!.classList).toContain('border-line');
    });

    it('lists segments in one card, names wrap, badges pearl', async () => {
      await open([RIDE, DESCENT]);
      const list = el().querySelector('ul[aria-label="Segmenti"]')!;
      expect(list.classList).toContain('divide-hairline');
      expect(list.classList).toContain('rounded-2xl');
      const name = list.querySelector('[data-test="segment-name"]')!;
      for (const c of ['min-w-0', 'font-bold', 'text-navy', 'wrap-anywhere']) {
        expect(name.classList).toContain(c);
      }
      const badges = [...list.querySelectorAll('[data-test="badge"]')];
      expect(badges.map(text)).toEqual(['Ciclismo', 'Salita', 'Ciclismo', 'Discesa']);
      expect(badges.every((b) => b.classList.contains('bg-pearl'))).toBe(true);
      expect(el().innerHTML).not.toMatch(OLD);
    });

    it('puts the map in a card', async () => {
      await open([RIDE]);
      expect(el().querySelector('app-card app-segments-map')).not.toBeNull();
    });

    it('lays out the proposals in one card under a section heading', async () => {
      await open([RIDE], '/segments?proposals=1', [proposal(), proposal({ id: 21 })]);
      const headings = [...el().querySelectorAll('h2')];
      expect(headings.map(text)).toEqual(['Proposti', 'I tuoi segmenti']);
      for (const h of headings) {
        expect(h.classList).toContain('text-[22px]');
        expect(h.classList).toContain('font-bold');
      }
      const list = el().querySelector('section ul')!;
      expect(list.classList).toContain('divide-hairline');
      const link = list.querySelector('a')!;
      expect(link.classList).toContain('text-navy');
      expect(link.classList).toContain('wrap-anywhere');
      // The answer form is restyled on its own (proposal-answer.spec.ts)
      expect(list.querySelector('li > div')!.innerHTML).not.toMatch(OLD);
    });

    it('uses the shared look for messages', async () => {
      await open([]);
      const empty = el().querySelector('app-card')!;
      expect(text(empty)).toContain('Non hai ancora segmenti');
      expect(empty.querySelector('a[href="/activities"]')?.classList).toContain('text-coral-deep');
      expect(el().innerHTML).not.toMatch(OLD);
    });

    it('shows an error in the shared alert', async () => {
      harness = await RouterTestingHarness.create('/segments');
      backend
        .expectOne('/api/garmin/segments')
        .flush(null, { status: 500, statusText: 'Server Error' });
      backend.expectOne(PROPOSED).flush([]);
      await settle(harness.fixture);
      expect(el().querySelector('[role=alert]')?.classList).toContain('border-danger-line');
    });

    it('says a segment was created in green', async () => {
      await open([RIDE], '/segments?proposals=1', [proposal()]);
      press(cards()[0], 'Crea segmento');
      backend.expectOne('/api/garmin/segments/20').flush(segment({ id: 20, name: 'Nuovo' }));
      await settle(harness.fixture);
      backend.expectOne(PROPOSED).flush([]);
      await settle(harness.fixture);
      expect(el().querySelector('[role=status]')?.classList).toContain('text-ok');
      expect(el().innerHTML).not.toMatch(OLD);
    });
  });
});
