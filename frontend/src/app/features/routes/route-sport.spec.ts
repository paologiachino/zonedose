import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../testing/settle';
import { chooseSport, sportButton } from '../../../testing/sport';
import { ROUTE_SPORTS, ROUTE_TYPES } from './routes.format';
import { RouteSportFields } from './route-sport';
import type { RouteSport } from './routes.service';

@Component({
  imports: [RouteSportFields],
  template: `<app-route-sport [(sport)]="sport" [(type)]="type" />`,
})
class Host {
  readonly sport = signal<RouteSport | null>(null);
  readonly type = signal<string | null>(null);
}

describe('RouteSportFields', () => {
  let fixture: ComponentFixture<Host>;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element) => node.textContent?.replace(/\s+/g, ' ').trim();
  const options = () => [...el().querySelectorAll('[role=option]')];
  const key = async (name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    sportButton(el()).dispatchEvent(event);
    await settle(fixture);
  };
  const active = () => {
    const id = sportButton(el()).getAttribute('aria-activedescendant');
    return id && text(document.getElementById(id)!);
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    document.body.append(el());
    await settle(fixture);
  });

  it('has every sport and type once, in groups, each with an icon of its own', async () => {
    expect(text(sportButton(el()))).toBe('Scegli lo sport');
    sportButton(el()).click();
    await settle(fixture);
    const groups = [...el().querySelectorAll('[role=group]')];
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Bici',
      'A piedi',
      'Sci',
      'Altro',
    ]);
    const all = ROUTE_SPORTS.flatMap((s) => [s, ...ROUTE_TYPES[s].map((t) => String(t.value))]);
    expect(options()).toHaveLength(all.length);
    expect(new Set(options().map(text)).size).toBe(all.length);
    const icons = options().map((o) => o.querySelector('path')!.getAttribute('d'));
    expect(new Set(icons).size).toBe(all.length);
  });

  it('sets the sport and the type together, and takes the type away', async () => {
    const { sport, type } = fixture.componentInstance;
    await chooseSport(fixture, el(), 'Trail');
    expect([sport(), type()]).toEqual(['other', 'trail_running']);
    expect(text(sportButton(el()))).toBe('Trail');
    expect(options()).toHaveLength(0);
    await chooseSport(fixture, el(), 'Ciclismo');
    expect([sport(), type()]).toEqual(['cycling', null]);
  });

  it('works with the keys alone', async () => {
    fixture.componentInstance.sport.set('cycling');
    await key('ArrowDown');
    expect(active()).toBe('Ciclismo');
    await key('ArrowDown');
    await key('ArrowDown');
    expect(active()).toBe('Gravel');
    await key('s');
    expect(active()).toBe('Sci di fondo');
    await key('End');
    expect(active()).toBe('Altro');
    await key('Escape');
    expect(options()).toHaveLength(0);
    expect(fixture.componentInstance.sport()).toBe('cycling');
    await key('ArrowUp');
    await key('ArrowDown');
    await key('Enter');
    expect(fixture.componentInstance.type()).toBe('road_biking');
  });

  it('closes when the focus or the page moves', async () => {
    for (const event of ['blur', 'scroll']) {
      sportButton(el()).click();
      await settle(fixture);
      expect(options().length).toBeGreaterThan(0);
      (event === 'blur' ? sportButton(el()) : document).dispatchEvent(new Event(event));
      await settle(fixture);
      expect(options()).toHaveLength(0);
    }
  });
});
