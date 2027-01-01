import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { proposal, segment } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { ProposalAnswer } from './proposal-answer';
import { Segment } from './segments.service';

describe('ProposalAnswer', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<ProposalAnswer>;
  let confirmed: Segment[];

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProposalAnswer);
    confirmed = [];
    fixture.componentInstance.confirmed.subscribe((s) => confirmed.push(s));
    fixture.componentRef.setInput('proposal', proposal());
    await settle(fixture);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const input = () => el().querySelector('input')!;
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;

  it('creates the segment with the typed name', async () => {
    input().value = '  Synthetic pass ';
    input().dispatchEvent(new Event('input'));
    button('Crea segmento').click();
    const request = backend.expectOne('/api/garmin/segments/20');
    expect(request.request.body).toEqual({ status: 'confirmed', name: 'Synthetic pass' });
    const created = segment({ id: 20, name: 'Synthetic pass' });
    request.flush(created);
    await settle(fixture);
    expect(confirmed).toEqual([created]);
  });

  it('uses the shared buttons and inputs', async () => {
    expect(button('Crea segmento').classList).toContain('bg-navy');
    expect(button('Non mi interessa').classList).toContain('border-line');
    expect(input().classList).toContain('bg-paper');
    button('Non mi interessa').click();
    backend
      .expectOne('/api/garmin/segments/20')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(el().querySelector('[role=alert]')?.classList).toContain('text-danger');
    expect(el().innerHTML).not.toMatch(/slate-|red-/);
  });
});
