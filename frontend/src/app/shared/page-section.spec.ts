import { Component, OnDestroy, OnInit } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PageSection } from './page-section';

let created = 0;
let destroyed = 0;

@Component({ selector: 'app-costly', template: 'costly content' })
class Costly implements OnInit, OnDestroy {
  ngOnInit(): void {
    created++;
  }
  ngOnDestroy(): void {
    destroyed++;
  }
}

@Component({
  imports: [PageSection, Costly],
  template: `
    <app-page-section key="one" heading="First">
      <ng-template><app-costly /></ng-template>
    </app-page-section>
    <app-page-section key="two" heading="Second">
      <ng-template>other content</ng-template>
    </app-page-section>
  `,
})
class Host {}

describe('PageSection', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    localStorage.clear();
    created = destroyed = 0;
  });
  afterEach(() => localStorage.clear());

  const sections = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('section')];
  const toggle = (i: number) => sections()[i].querySelector<HTMLButtonElement>('h2 button')!;
  const body = (i: number) =>
    document.getElementById(toggle(i).getAttribute('aria-controls')!) as HTMLElement;

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
  }

  async function press(i: number): Promise<void> {
    toggle(i).click();
    await fixture.whenStable();
  }

  it('starts open, named by its heading', async () => {
    await open();
    expect(toggle(0).textContent?.trim()).toBe('First');
    expect(toggle(0).getAttribute('aria-expanded')).toBe('true');
    expect(sections()[0].getAttribute('aria-labelledby')).toBe(
      sections()[0].querySelector('h2')!.id,
    );
    expect(body(0).hidden).toBe(false);
    expect(body(0).textContent).toContain('costly content');
  });

  it('hides its content without throwing it away, and leaves the others alone', async () => {
    await open();
    await press(0);
    expect(toggle(0).getAttribute('aria-expanded')).toBe('false');
    expect(body(0).hidden).toBe(true);
    expect(body(1).hidden).toBe(false);
    await press(0);
    expect(body(0).hidden).toBe(false);
    expect([created, destroyed]).toEqual([1, 0]);
  });

  it('stays closed at the next page, and creates its content only once opened', async () => {
    await open();
    await press(0);
    fixture.destroy();
    created = 0;
    await open();
    expect(toggle(0).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(1).getAttribute('aria-expanded')).toBe('true');
    expect(created).toBe(0);
    await press(0);
    expect(created).toBe(1);
    fixture.destroy();
    await open();
    expect(toggle(0).getAttribute('aria-expanded')).toBe('true');
  });

  it('opens when what the browser kept makes no sense', async () => {
    localStorage.setItem('zonedose.closed-sections', '{"not":"a list"}');
    await open();
    expect(toggle(0).getAttribute('aria-expanded')).toBe('true');
  });
});
