import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Area } from './crop';
import { PhotoEditor } from './photo-editor';
import { OpenPhoto } from './photo-files';

/** 400 by 200 pixels, so the frame shows 200 of them at the lowest zoom. */
const PHOTO: OpenPhoto = {
  url: 'data:,',
  width: 400,
  height: 200,
  image: document.createElement('img'),
};

describe('PhotoEditor', () => {
  let fixture: ComponentFixture<PhotoEditor>;
  let el: HTMLElement;
  let frame: HTMLElement;
  let saved: Area[];
  let cancelled: number;

  beforeEach(() => {
    fixture = TestBed.createComponent(PhotoEditor);
    fixture.componentRef.setInput('photo', PHOTO);
    saved = [];
    cancelled = 0;
    fixture.componentInstance.save.subscribe((area) => saved.push(area));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    frame = el.querySelector<HTMLElement>('[data-testid=frame]')!;
    frame.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    frame.setPointerCapture = vi.fn();
  });

  function button(label: string): HTMLButtonElement {
    return [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
    )!;
  }

  function pointer(type: string, pointerId: number, clientX: number, clientY: number): void {
    frame.dispatchEvent(
      new PointerEvent(type, { pointerId, clientX, clientY, button: 0, bubbles: true }),
    );
    fixture.detectChanges();
  }

  function key(name: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    frame.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  /** What "Salva" would save now. */
  function area(): Area {
    button('Salva').click();
    return saved.at(-1)!;
  }

  it('saves the centred square when nothing is touched', () => {
    expect(area()).toEqual({ x: 100, y: 0, side: 200 });
  });

  it('shows the photo where the saved square says', () => {
    key('ArrowRight');
    const image = el.querySelector('img')!;
    const { x, side } = area();
    expect(parseFloat(image.style.width)).toBeCloseTo((400 / side) * 100);
    expect(parseFloat(image.style.left)).toBeCloseTo((-x / side) * 100);
  });

  it('moves by dragging, and stops when the pointer is released', () => {
    pointer('pointerdown', 1, 50, 50);
    pointer('pointermove', 1, 75, 50);
    pointer('pointerup', 1, 75, 50);
    pointer('pointermove', 1, 10, 50);
    expect(area()).toEqual({ x: 50, y: 0, side: 200 });
  });

  it('zooms with the wheel without scrolling the page', () => {
    const wheel = new WheelEvent('wheel', {
      deltaY: -100,
      clientX: 50,
      clientY: 50,
      cancelable: true,
    });
    frame.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(area().side).toBeLessThan(200);
  });

  it('zooms with two fingers, and does not jump when one is lifted', () => {
    pointer('pointerdown', 1, 40, 50);
    pointer('pointerdown', 2, 60, 50);
    pointer('pointermove', 1, 30, 50);
    pointer('pointermove', 2, 70, 50);
    const zoomed = area();
    expect(zoomed.side).toBeCloseTo(100);

    pointer('pointerup', 1, 30, 50);
    pointer('pointermove', 2, 70, 50);
    expect(area()).toEqual(zoomed);
    pointer('pointermove', 2, 80, 50);
    expect(area().x).toBeCloseTo(zoomed.x - 10);
  });

  it('moves with the arrows and zooms with + and -, without scrolling the page', () => {
    expect(key('ArrowRight').defaultPrevented).toBe(true);
    expect(area().x).toBeLessThan(100);
    key('ArrowLeft');
    expect(area().x).toBeCloseTo(100);

    key('+');
    expect(area().side).toBeLessThan(200);
    key('ArrowDown');
    key('ArrowUp');
    key('-');
    expect(area().side).toBeCloseTo(200);
  });

  it('leaves the other keys to the page', () => {
    expect(key('Tab').defaultPrevented).toBe(false);
  });

  it('zooms with the slider and the buttons, which stop at the ends', () => {
    const slider = el.querySelector<HTMLInputElement>('input[type=range]')!;
    expect(button('Riduci').disabled).toBe(true);

    slider.value = '2';
    slider.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(area().side).toBe(100);

    button('Ingrandisci').click();
    fixture.detectChanges();
    expect(area().side).toBeLessThan(100);
    expect(Number(slider.value)).toBeGreaterThan(2);

    slider.value = '4';
    slider.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Ingrandisci').disabled).toBe(true);
  });

  it('frames the photo with a secondary cancel and a primary save', () => {
    expect(button('Annulla').classList).toContain('border-line');
    expect(button('Salva').classList).toContain('bg-navy');
    expect(frame.classList).toContain('ring-line');
    expect(el.innerHTML).not.toMatch(/bg-coral|navy\/70/);
  });

  it('cancels', () => {
    button('Annulla').click();
    expect(cancelled).toBe(1);
    expect(saved).toEqual([]);
  });

  it('cannot save twice while a save is running', () => {
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect([...el.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
  });
});
