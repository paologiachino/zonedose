import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { fakeAttachments } from '../../../testing/attachments';
import { poi } from '../../../testing/poi';
import { settle } from '../../../testing/settle';
import { AttachmentsStore } from '../attachments/attachments.store';
import { PoiForm } from './poi-form';
import { PoiChange, PoiIn, PoiService } from './poi.service';
import { PoiStore } from './poi.store';

describe('PoiForm', () => {
  let fixture: ComponentFixture<PoiForm>;
  let refuse: boolean;
  let asked: PoiIn[];
  let saved: string[];
  let changes: PoiChange[];

  beforeEach(async () => {
    localStorage.clear();
    refuse = false;
    asked = [];
    saved = [];
    changes = [];
    const add = async (place: PoiIn) => {
      if (refuse) {
        throw new HttpErrorResponse({ status: 503 });
      }
      asked.push(place);
      return { ...place, id: 9, shared: false };
    };
    const change = async (id: number, asked: PoiChange) => (
      changes.push(asked),
      poi({ id, ...asked })
    );
    TestBed.configureTestingModule({
      providers: [
        AttachmentsStore,
        fakeAttachments(),
        PoiStore,
        { provide: PoiService, useValue: { add, change } },
      ],
    });
    fixture = TestBed.createComponent(PoiForm);
    fixture.componentRef.setInput('target', { at: [7.3, 45.7], altitude: null });
    fixture.componentInstance.saved.subscribe((name) => saved.push(name));
    await settle(fixture);
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const submit = () => el().querySelector<HTMLButtonElement>('button[type=submit]')!;
  const write = async (field: string, value: string) => {
    const input = el().querySelector<HTMLInputElement>(`[name=${field}]`)!;
    input.value = value;
    input.dispatchEvent(new Event(field === 'poi-kind' ? 'change' : 'input'));
    await settle(fixture);
  };

  it('wants a name, and saves what was written', async () => {
    expect(submit().disabled).toBe(true);
    await write('poi-name', '  ');
    expect(submit().disabled).toBe(true);
    await write('poi-name', 'Synthetic lake');
    await write('poi-kind', 'lake');
    await write('poi-note', ' Cold ');
    submit().click();
    await settle(fixture);
    expect(asked[0]).toMatchObject({ name: 'Synthetic lake', kind: 'lake', note: 'Cold' });
    expect(saved).toEqual(['Synthetic lake']);
  });

  it('keeps what was written when only the altitude arrives', async () => {
    await write('poi-name', 'Synthetic lake');
    fixture.componentRef.setInput('target', { at: [7.3, 45.7], altitude: 2100 });
    await settle(fixture);
    submit().click();
    await settle(fixture);
    expect(asked[0]).toMatchObject({ name: 'Synthetic lake', altitude_m: 2100 });
    fixture.componentRef.setInput('target', { at: [7.4, 45.7], altitude: null });
    await settle(fixture);
    expect(el().querySelector<HTMLInputElement>('[name=poi-name]')!.value).toBe('');
  });

  it('takes back a shared one that becomes a home', async () => {
    fixture.componentRef.setInput('target', poi({ shared: true }));
    await settle(fixture);
    submit().click();
    await settle(fixture);
    expect(el().textContent).not.toContain('Casa resta privata');
    await write('poi-kind', 'home');
    expect(el().textContent).toContain('Casa resta privata');
    submit().click();
    await settle(fixture);
    expect(changes.map((c) => [c.kind, c.shared])).toEqual([
      ['destination', true],
      ['home', false],
    ]);
  });

  it('has photos and posts only for one there is already', async () => {
    expect(el().querySelector('app-photos-and-posts')).toBeNull();
    await TestBed.inject(AttachmentsStore).show({ on: 'poi', id: 1 });
    fixture.componentRef.setInput('target', poi());
    await settle(fixture);
    expect(el().textContent).toContain('Si salvano subito');
    expect(el().textContent).toContain('Aggiungi foto');
    // A form in a form would save the point instead of the post
    expect(el().querySelector('form app-photos-and-posts')).toBeNull();
  });

  it('can be a viewpoint', async () => {
    const kinds = [...el().querySelectorAll('[name=poi-kind] option')].map((o) => o.textContent);
    expect(kinds).toContain('Panorama');
    fixture.componentRef.setInput('target', poi());
    await settle(fixture);
    await write('poi-kind', 'viewpoint');
    submit().click();
    await settle(fixture);
    expect(changes.map((c) => c.kind)).toEqual(['viewpoint']);
  });

  it('keeps what was written when it is not saved', async () => {
    refuse = true;
    await write('poi-name', 'Synthetic lake');
    submit().click();
    await settle(fixture);
    expect(el().textContent).toContain('il server non risponde');
    expect(el().querySelector<HTMLInputElement>('[name=poi-name]')!.value).toBe('Synthetic lake');
    expect(submit().disabled).toBe(false);
    expect(saved).toEqual([]);
  });
});
