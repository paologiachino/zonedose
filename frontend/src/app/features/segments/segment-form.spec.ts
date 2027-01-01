import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { segmentDetail } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { syntheticTrack } from '../../../testing/track';
import { SegmentForm } from './segment-form';
import { SegmentPicker } from './segment-picker';

const REQUEST = { method: 'POST', url: '/api/garmin/segments' };

describe('SegmentForm', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<SegmentForm>;
  let created: number;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        SegmentPicker,
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SegmentForm);
    created = 0;
    fixture.componentInstance.created.subscribe(() => created++);
    fixture.componentRef.setInput('activityId', 5);
    fixture.componentRef.setInput('track', syntheticTrack());
    await select(10, 110);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const input = () => el().querySelector('input');
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label));

  async function select(from: number, to: number): Promise<void> {
    TestBed.inject(SegmentPicker).select({ from, to });
    await settle(fixture);
  }

  async function openForm(): Promise<void> {
    button('Crea segmento')!.click();
    await settle(fixture);
  }

  async function type(name: string): Promise<void> {
    input()!.value = name;
    input()!.dispatchEvent(new Event('input'));
    await settle(fixture);
  }

  it('suggests a name from the stretch and creates the segment', async () => {
    expect(input()).toBeNull();
    await openForm();
    // 100 points, 10 m apart, climbing half a metre each
    expect(input()!.value).toBe('Salita di 1 km al 5%');
    button('Salva')!.click();
    button('Salva')!.click();
    const req = backend.expectOne(REQUEST);
    expect(req.request.body).toEqual({
      activity_id: 5,
      from: 10,
      to: 110,
      name: 'Salita di 1 km al 5%',
    });
    req.flush(segmentDetail({ passes: 3 }));
    await settle(fixture);
    expect(created).toBe(1);
    const message = el().querySelector('[role=status]')!;
    expect(message.textContent).toContain('3 passaggi');
    expect(message.querySelector('a')?.getAttribute('href')).toBe('/segments/7');
    // The same stretch twice would be two equal segments
    expect(button('Crea segmento')).toBeUndefined();
  });

  it('puts the cursor in the name when the form opens', async () => {
    document.body.appendChild(el());
    await openForm();
    expect(document.activeElement).toBe(input());
    el().remove();
  });

  it('follows the stretch with the name until one is typed', async () => {
    await openForm();
    await select(10, 60);
    expect(input()!.value).toBe('Salita di 500 m al 5%');
    await type('My climb');
    await select(10, 80);
    expect(input()!.value).toBe('My climb');
  });

  it('does not create a stretch that is too short', async () => {
    await select(10, 39);
    expect(button('Crea segmento')).toBeUndefined();
    expect(el().textContent).toContain('almeno 300 m');
    await select(10, 40);
    expect(button('Crea segmento')).toBeDefined();
  });

  it('needs a name', async () => {
    await openForm();
    await type('   ');
    expect(button('Salva')!.disabled).toBe(true);
  });

  it('keeps the name when the creation fails', async () => {
    await openForm();
    await type('My climb');
    button('Salva')!.click();
    backend.expectOne(REQUEST).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(el().querySelector('[role=alert]')?.textContent).toContain('creare il segmento');
    expect(input()!.value).toBe('My climb');
    expect(created).toBe(0);
  });

  it('offers to create again for another stretch', async () => {
    await openForm();
    button('Salva')!.click();
    backend.expectOne(REQUEST).flush(segmentDetail());
    await settle(fixture);
    await select(200, 300);
    expect(el().querySelector('[role=status]')).toBeNull();
    expect(button('Crea segmento')).toBeDefined();
  });

  it('finishes a creation when the selection is cleared meanwhile', async () => {
    await openForm();
    button('Salva')!.click();
    const req = backend.expectOne(REQUEST);
    TestBed.inject(SegmentPicker).select(null);
    await settle(fixture);
    req.flush(segmentDetail());
    await settle(fixture);
    expect(created).toBe(1);
    expect(el().querySelector('[role=status]')?.textContent).toContain('Segmento creato');
  });

  it('is quiet when the page was left before the answer', async () => {
    await openForm();
    button('Salva')!.click();
    const req = backend.expectOne(REQUEST);
    fixture.destroy();
    req.flush(segmentDetail());
    await Promise.resolve();
    expect(created).toBe(0);
  });

  it('uses the shared buttons and inputs', async () => {
    expect(button('Crea segmento')!.classList).toContain('border-line');
    await openForm();
    const form = el().querySelector('form')!;
    expect(form.classList).toContain('rounded-2xl');
    expect(form.classList).toContain('border-hairline');
    expect(button('Salva')!.classList).toContain('bg-navy');
    expect(button('Annulla')!.classList).toContain('border-line');
    expect(input()!.classList).toContain('bg-paper');
    button('Salva')!.click();
    backend.expectOne(REQUEST).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(el().querySelector('[role=alert]')?.classList).toContain('text-danger');
    expect(el().innerHTML).not.toMatch(/slate-|emerald-|red-/);
  });

  it('says a segment was created in green', async () => {
    await openForm();
    button('Salva')!.click();
    backend.expectOne(REQUEST).flush(segmentDetail({ passes: 3 }));
    await settle(fixture);
    expect(el().querySelector('[role=status]')?.classList).toContain('text-ok');
    expect(el().innerHTML).not.toMatch(/slate-|emerald-|red-/);
  });

  it('moves the ends, and does not save what became too short', async () => {
    await select(10, 42);
    await openForm();
    expect(el().textContent).toContain('320 m');
    el().querySelector<HTMLButtonElement>('[aria-label="Sposta la fine 50 m indietro"]')!.click();
    await settle(fixture);
    expect(TestBed.inject(SegmentPicker).range()).toEqual({ from: 10, to: 37 });
    expect(el().textContent).toContain('almeno 300 m');
    expect(button('Salva')!.disabled).toBe(true);
    el().querySelector<HTMLButtonElement>('[aria-label="Sposta la fine 50 m avanti"]')!.click();
    await settle(fixture);
    expect(button('Salva')!.disabled).toBe(false);
  });

  it('keeps the stretch of the profile when the form is left', async () => {
    await openForm();
    button('Annulla')!.click();
    await settle(fixture);
    expect(TestBed.inject(SegmentPicker).range()).toEqual({ from: 10, to: 110 });
    expect(button('Crea segmento')).toBeDefined();
  });
});
