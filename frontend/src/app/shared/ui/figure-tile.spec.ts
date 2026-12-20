import { TestBed } from '@angular/core/testing';

import { FigureTile } from './figure-tile';

describe('FigureTile', () => {
  async function render(inputs: Record<string, unknown>): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(FigureTile);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows label, value with its unit and detail on a raised white tile', async () => {
    const el = await render({ label: 'Distanza', value: '50', unit: 'km', detail: 'in 5 uscite' });
    expect(el.textContent).toContain('Distanza');
    expect(el.querySelector('[data-part=value]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '50 km',
    );
    expect(el.textContent).toContain('in 5 uscite');
    expect(el.classList).toContain('bg-white');
    expect(el.classList).toContain('shadow-raised');
  });

  it('sits on navy-raised with a muted label in the dark tone', async () => {
    const el = await render({ label: 'FC media', value: '167', unit: 'bpm', tone: 'dark' });
    expect(el.classList).toContain('bg-navy-raised');
    expect(el.querySelector('[data-part=label]')?.classList).toContain('text-muted-on-navy');
  });

  it('keeps a value with a space, such as a duration, on one line', async () => {
    const el = await render({ label: 'Durata', value: '7h 30m', tone: 'dark' });
    expect(el.querySelector('[data-part=number]')?.textContent).toBe('7h 30m');
    expect(el.querySelector('[data-part=number]')?.classList).toContain('whitespace-nowrap');
  });

  it('shrinks a long number to the tile rather than spilling out of it', async () => {
    const el = await render({ label: 'Tempo', value: '123h 45m' });
    expect(el.classList).toContain('@container');
    expect(el.querySelector('[data-part=number]')?.classList).toContain(
      'text-[length:min(1em,19cqw)]',
    );
  });

  it('keeps a short number at full size, however narrow the tile', async () => {
    const el = await render({ label: 'Punteggio', value: '85' });
    expect(el.querySelector('[data-part=number]')?.classList).not.toContain(
      'text-[length:min(1em,19cqw)]',
    );
  });

  it('lets the unit move under a wide value, rather than out of the tile', async () => {
    const el = await render({ label: 'Fascia', value: '44–60', unit: 'ms', tone: 'dark' });
    const unit = el.querySelector('[data-part=unit]')!;
    expect(unit.closest('.whitespace-nowrap')).toBeNull();
    expect(unit.textContent).toBe(' ms');
  });

  it('leaves out the unit when there is none, with no stray space', async () => {
    const el = await render({ label: 'Durata', value: '—' });
    const value = el.querySelector('[data-part=value]') as HTMLElement;
    expect(value.textContent).toBe('—');
    expect(value.querySelector('[data-part=unit]')).toBeNull();
  });
});
