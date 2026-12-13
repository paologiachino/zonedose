import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';

import { Area, area, Crop, MAX_ZOOM, MIN_ZOOM, move, start, zoomTo } from './crop';
import { OpenPhoto } from './photo-files';

interface Point {
  x: number;
  y: number;
}

/** One press of an arrow, in frame widths. */
const KEY_STEP = 0.05;
const ZOOM_STEP = 0.2;
/** How fast the wheel zooms, per pixel of scrolling. */
const WHEEL_SPEED = 0.002;
/** Firefox counts some wheels in lines, not pixels. */
const WHEEL_LINE = 16;

/**
 * Frames a photo before it is saved: drag, wheel, two fingers, keyboard, slider.
 * The frame is round, as the photo will look; what is saved is the square around it.
 */
@Component({
  selector: 'app-photo-editor',
  template: `
    <div class="flex flex-col items-center gap-4">
      <!-- touch-none: the browser would scroll or zoom the page with the same fingers -->
      <div
        #frame
        data-testid="frame"
        role="application"
        tabindex="0"
        aria-label="Inquadratura della foto: frecce per spostare, più e meno per lo zoom"
        class="relative aspect-square w-64 max-w-full cursor-grab touch-none overflow-hidden rounded-full bg-white ring-2 ring-navy/20 select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-coral active:cursor-grabbing"
        (pointerdown)="press($event)"
        (pointermove)="drag($event)"
        (pointerup)="release($event)"
        (pointercancel)="release($event)"
        (wheel)="wheel($event)"
        (keydown)="key($event)"
      >
        <img
          [src]="photo().url"
          alt=""
          draggable="false"
          class="pointer-events-none absolute max-w-none"
          [style.width.%]="placed().width"
          [style.height.%]="placed().height"
          [style.left.%]="placed().left"
          [style.top.%]="placed().top"
        />
      </div>

      <div class="flex w-64 max-w-full items-center gap-3">
        <button
          type="button"
          aria-label="Riduci"
          [class]="zoomButton"
          [disabled]="busy() || crop().zoom <= min"
          (click)="zoomBy(-zoomStep)"
        >
          −
        </button>
        <input
          type="range"
          aria-label="Zoom"
          class="min-w-0 flex-1 accent-navy"
          step="0.01"
          [min]="min"
          [max]="max"
          [value]="crop().zoom"
          [attr.aria-valuetext]="percent()"
          [disabled]="busy()"
          (input)="zoom($any($event.target).valueAsNumber)"
        />
        <button
          type="button"
          aria-label="Ingrandisci"
          [class]="zoomButton"
          [disabled]="busy() || crop().zoom >= max"
          (click)="zoomBy(zoomStep)"
        >
          +
        </button>
      </div>
      <p class="text-center text-xs text-navy/70">Trascina la foto per spostarla.</p>

      <div class="flex gap-2">
        <button
          type="button"
          class="rounded-lg border border-navy/20 px-4 py-2 text-sm font-medium text-navy hover:bg-navy/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:opacity-50"
          [disabled]="busy()"
          (click)="cancelled.emit()"
        >
          Annulla
        </button>
        <button
          type="button"
          class="rounded-lg bg-coral px-4 py-2 text-sm font-semibold text-navy hover:bg-coral/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:opacity-50"
          [disabled]="busy()"
          (click)="save.emit(shown())"
        >
          {{ busy() ? 'Salvo…' : 'Salva' }}
        </button>
      </div>
    </div>
  `,
})
export class PhotoEditor {
  readonly photo = input.required<OpenPhoto>();
  readonly busy = input(false);
  /** The square of the photo to save. */
  readonly save = output<Area>();
  readonly cancelled = output<void>();

  protected readonly min = MIN_ZOOM;
  protected readonly max = MAX_ZOOM;
  protected readonly zoomStep = ZOOM_STEP;
  protected readonly zoomButton =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-navy/20 text-lg text-navy hover:bg-navy/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:opacity-40';

  /** Starts again with every photo. */
  protected readonly crop = linkedSignal<Crop>(() => start(this.photo()));
  protected readonly shown = computed(() => area(this.photo(), this.crop()));
  protected readonly percent = computed(() => `${Math.round(this.crop().zoom * 100)}%`);
  /** The whole photo around the frame, in percent of the frame: right at any frame size. */
  protected readonly placed = computed(() => {
    const { x, y, side } = this.shown();
    const { width, height } = this.photo();
    return {
      width: (width / side) * 100,
      height: (height / side) * 100,
      left: (-x / side) * 100,
      top: (-y / side) * 100,
    };
  });

  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');
  /** Fingers (or the mouse button) down on the frame, where each was last seen. */
  private readonly pointers = new Map<number, Point>();

  constructor() {
    // The buttons that opened the editor are gone: the keyboard continues here
    afterNextRender(() => this.frame().nativeElement.focus({ preventScroll: true }));
  }

  protected press(event: PointerEvent): void {
    if (event.button !== 0 || this.busy()) {
      return;
    }
    // A drag goes on outside the frame
    this.frame().nativeElement.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, this.inFrame(event));
  }

  protected drag(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId) || this.busy()) {
      return;
    }
    const before = this.grip();
    this.pointers.set(event.pointerId, this.inFrame(event));
    const after = this.grip();
    const zoomed =
      before.spread > 0 && after.spread > 0
        ? zoomTo(
            this.photo(),
            this.crop(),
            this.crop().zoom * (after.spread / before.spread),
            before,
          )
        : this.crop();
    this.crop.set(move(this.photo(), zoomed, after.x - before.x, after.y - before.y));
  }

  protected release(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
  }

  protected wheel(event: WheelEvent): void {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    const pixels = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1);
    this.zoom(this.crop().zoom * Math.exp(-pixels * WHEEL_SPEED), this.inFrame(event));
  }

  protected key(event: KeyboardEvent): void {
    // With a modifier the key is the browser's, for example Ctrl and + for the page's zoom
    if (event.ctrlKey || event.metaKey || event.altKey || this.busy()) {
      return;
    }
    switch (event.key) {
      case 'ArrowLeft':
        this.moveBy(-KEY_STEP, 0);
        break;
      case 'ArrowRight':
        this.moveBy(KEY_STEP, 0);
        break;
      case 'ArrowUp':
        this.moveBy(0, -KEY_STEP);
        break;
      case 'ArrowDown':
        this.moveBy(0, KEY_STEP);
        break;
      case '+':
        this.zoomBy(ZOOM_STEP);
        break;
      case '-':
        this.zoomBy(-ZOOM_STEP);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  protected zoomBy(step: number): void {
    this.zoom(this.crop().zoom + step);
  }

  protected zoom(value: number, at?: Point): void {
    this.crop.set(zoomTo(this.photo(), this.crop(), value, at));
  }

  private moveBy(dx: number, dy: number): void {
    this.crop.set(move(this.photo(), this.crop(), dx, dy));
  }

  /** The middle of the fingers, and how far apart they are (0 with one). */
  private grip(): Point & { spread: number } {
    const [a, b = a] = this.pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  private inFrame(event: MouseEvent): Point {
    const box = this.frame().nativeElement.getBoundingClientRect();
    return {
      x: (event.clientX - box.left) / box.width,
      y: (event.clientY - box.top) / box.height,
    };
  }
}
