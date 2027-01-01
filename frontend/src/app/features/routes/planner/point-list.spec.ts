import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../../testing/settle';
import { add, EMPTY, History, reorder } from './drawing';
import { PointList, Reorder } from './point-list';

const ROW = 50;

@Component({
  imports: [PointList],
  template: `<app-point-list [points]="history().now" (reordered)="apply($event)" />`,
})
class Host {
  readonly history = signal<History>(
    [1, 2, 3, 4].reduce((h, lon) => add(h, [lon, 45]), EMPTY as History),
  );
  readonly changes: Reorder[] = [];

  apply(change: Reorder): void {
    this.changes.push(change);
    this.history.update((h) => reorder(h, change.from, change.to));
  }
}

describe('PointList', () => {
  let fixture: ComponentFixture<Host>;
  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () => [...el().querySelectorAll('li')];
  const grip = (index: number) => rows()[index].querySelector('button')!;
  const order = () => fixture.componentInstance.history().now.map((p) => p.lon);

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    document.body.append(el());
    await settle(fixture);
    // jsdom has no layout: rows of 50 px, one after the other from 200 px down
    rows().forEach((row, i) => {
      row.getBoundingClientRect = () => ({ top: 200 + i * ROW, height: ROW }) as DOMRect;
    });
  });
  afterEach(() => el().remove());

  const pointer = async (type: string, on: Element, clientY = 0) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY });
    on.dispatchEvent(Object.assign(event, { pointerId: 1 }));
    await settle(fixture);
  };

  it('puts a point where it is let go, once', async () => {
    const taken = grip(0);
    await pointer('pointerdown', taken, 225);
    await pointer('pointermove', taken, 285);
    // The others make room, but the order is still the one before
    expect(rows().map((r) => r.style.transform)).toEqual([
      'translateY(60px)',
      'translateY(-50px)',
      'translateY(0px)',
      'translateY(0px)',
    ]);
    expect(order()).toEqual([1, 2, 3, 4]);
    await pointer('pointermove', taken, 340);
    await pointer('pointerup', taken, 340);
    expect(fixture.componentInstance.changes).toEqual([{ from: 0, to: 2 }]);
    expect(order()).toEqual([2, 3, 1, 4]);
    expect(rows().every((r) => r.style.transform === '')).toBe(true);
  });

  it('goes up as well, and not past the ends', async () => {
    await pointer('pointerdown', grip(2), 325);
    await pointer('pointermove', grip(2), -500);
    await pointer('pointerup', grip(2), -500);
    expect(order()).toEqual([3, 1, 2, 4]);
  });

  it('changes nothing when the point is not moved, or the drag is interrupted', async () => {
    await pointer('pointerdown', grip(1), 275);
    await pointer('pointermove', grip(1), 285);
    await pointer('pointerup', grip(1), 285);
    await pointer('pointerdown', grip(1), 275);
    await pointer('pointermove', grip(1), 400);
    await pointer('pointercancel', grip(1));
    await pointer('pointerup', grip(1), 400);
    expect(fixture.componentInstance.changes).toEqual([]);
    expect(rows().every((r) => r.style.transform === '')).toBe(true);
  });

  it('moves a point with the arrows, which stays the one in focus', async () => {
    const press = async (key: string) => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await settle(fixture);
    };
    grip(0).focus();
    await press('ArrowUp');
    expect(fixture.componentInstance.changes).toEqual([]);
    await press('ArrowDown');
    await press('ArrowDown');
    expect(order()).toEqual([2, 3, 1, 4]);
    expect(document.activeElement).toBe(grip(2));
    expect(el().querySelector('[aria-live]')?.textContent).toBe('Il punto ora è al posto 3 di 4');
  });

  it('scrolls the box it is in, and not the page, for a point held at its edge', async () => {
    const box = el();
    box.style.overflowY = 'auto';
    Object.defineProperties(box, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
    box.getBoundingClientRect = () => ({ top: 100, bottom: 400 }) as DOMRect;
    const inBox = vi.fn();
    box.scrollBy = inBox as typeof box.scrollBy;
    const page = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    await pointer('pointerdown', grip(0), 225);
    await pointer('pointermove', grip(0), 390);
    await vi.waitFor(() => expect(inBox).toHaveBeenCalled());
    await pointer('pointercancel', grip(0));
    expect(page).not.toHaveBeenCalled();
    page.mockRestore();
  });
});
