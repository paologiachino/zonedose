import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PageSection } from './page-section';
import { SectionMenu } from './section-menu';

@Component({
  imports: [PageSection, SectionMenu],
  template: `
    <app-section-menu />
    @if (first()) {
      <app-page-section key="one" heading="First">
        <ng-template>one</ng-template>
      </app-page-section>
    }
    @if (second()) {
      <app-page-section key="two" heading="Second">
        <ng-template>two</ng-template>
      </app-page-section>
    }
  `,
})
class Host {
  readonly first = signal(true);
  readonly second = signal(true);
}

describe('SectionMenu', () => {
  let fixture: ComponentFixture<Host>;
  let scrolled: Element[];
  const original = Element.prototype.scrollIntoView;

  beforeEach(async () => {
    localStorage.clear();
    scrolled = [];
    // jsdom has no layout, so it cannot scroll
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
    fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = original;
    localStorage.clear();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const entries = () =>
    [...el().querySelectorAll('nav li button')].map((b) => b.textContent?.trim());
  const expanded = () =>
    [...el().querySelectorAll('h2 button')].map((b) => b.getAttribute('aria-expanded'));
  const button = (label: string) =>
    [...el().querySelectorAll<HTMLButtonElement>('app-section-menu button')].find(
      (b) => b.textContent?.trim() === label,
    );
  async function press(label: string): Promise<void> {
    button(label)!.click();
    await fixture.whenStable();
  }

  it('lists the sections there are, in the order of the page', async () => {
    expect(entries()).toEqual(['First', 'Second']);
    fixture.componentInstance.first.set(false);
    await fixture.whenStable();
    // With one section there is nowhere to go
    expect(el().querySelector('nav')).toBeNull();
    fixture.componentInstance.first.set(true);
    await fixture.whenStable();
    expect(entries()).toEqual(['First', 'Second']);
  });

  it('goes to a section, opening it when closed', async () => {
    await press('Chiudi tutte');
    await press('Second');
    expect(expanded()).toEqual(['false', 'true']);
    const section = el().querySelectorAll('section')[1];
    expect(scrolled).toEqual([section]);
    // The keyboard goes on from there
    expect(document.activeElement).toBe(section.querySelector('h2 button'));
  });

  it('closes every section, then opens them all', async () => {
    el().querySelector<HTMLButtonElement>('h2 button')!.click();
    await fixture.whenStable();
    expect(button('Chiudi tutte')!.querySelector('svg')).not.toBeNull();
    await press('Chiudi tutte');
    expect(expanded()).toEqual(['false', 'false']);
    await press('Apri tutte');
    expect(expanded()).toEqual(['true', 'true']);
    expect(button('Chiudi tutte')).toBeDefined();
  });

  it('leaves alone the closed sections of other pages', async () => {
    localStorage.setItem('zonedose.closed-sections', '["elsewhere"]');
    await press('Chiudi tutte');
    await press('Apri tutte');
    expect(JSON.parse(localStorage.getItem('zonedose.closed-sections')!)).toEqual(['elsewhere']);
  });

  it('shows the sections as white pills on paper, bleeding to the page edge', () => {
    for (const b of el().querySelectorAll('nav li button')) {
      for (const c of ['rounded-full', 'border-line', 'bg-white', 'font-bold']) {
        expect(b.classList).toContain(c);
      }
    }
    const bar = el().querySelector('app-section-menu > div')!;
    for (const c of ['bg-paper', 'border-hairline', '-mx-3.5', 'px-3.5', 'sm:-mx-6', 'md:-mx-10']) {
      expect(bar.classList).toContain(c);
    }
    expect(el().querySelector('app-section-menu')?.innerHTML).not.toMatch(/slate-/);
  });
});
