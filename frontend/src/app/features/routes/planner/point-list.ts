import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';

import { pointLabel, pointSign, Waypoints } from './drawing';

/** From one position of the list to another, counted from 0. */
export interface Reorder {
  from: number;
  to: number;
}

interface Drag extends Reorder {
  /** Pixels from where the row was taken. */
  by: number;
  /** Of the row taken: how much the others make room. */
  height: number;
}

const ICON =
  'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy';

/** Pixels from the edge where the page, or the box the list is in, scrolls by itself during a drag. */
const EDGE = 72;
const SCROLL_STEP = 9;

/**
 * The points of the route in order, which is changed by dragging them. With pointer events and not
 * the drag and drop of HTML, which touch screens do not have. The order changes when the point is
 * let go: until then only the rows move, and nothing is asked of the routing engine.
 */
@Component({
  selector: 'app-point-list',
  host: { class: 'block' },
  template: `
    <ol aria-label="Punti" class="flex flex-col divide-y divide-hairline">
      @for (p of points(); track p.id; let i = $index) {
        <li
          #row
          class="flex items-center gap-2 bg-white py-2"
          [class]="drag() ? (drag()?.from === i ? taken : 'transition-transform') : ''"
          [style.transform]="shifts()[i]"
        >
          <button
            #grip
            type="button"
            class="mr-auto flex min-w-0 cursor-grab touch-none items-center gap-2 rounded-lg py-1 pr-3 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy active:cursor-grabbing"
            [attr.aria-label]="labels()[i] + ': con le frecce cambi il suo posto'"
            (pointerdown)="take($event, i)"
            (pointermove)="follow($event)"
            (pointerup)="drop()"
            (pointercancel)="cancel()"
            (keydown)="key($event, i)"
          >
            <svg aria-hidden="true" viewBox="0 0 10 16" class="h-4 w-2.5 shrink-0 fill-muted">
              @for (y of [2, 8, 14]; track y) {
                <circle cx="2" [attr.cy]="y" r="1.5" />
                <circle cx="8" [attr.cy]="y" r="1.5" />
              }
            </svg>
            <span
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white"
              >{{ sign(i, points().length) }}</span
            >
            @if (p.name; as name) {
              <span class="min-w-0 text-left text-sm">
                <span class="line-clamp-2 wrap-break-word">{{ name }}</span>
                <span class="block text-[13px] text-muted">{{ notes()[i] }}</span>
              </span>
            } @else {
              <span class="text-sm">{{ notes()[i] }}</span>
            }
          </button>
          <button
            type="button"
            [class]="icon"
            title="Centra sulla mappa"
            [attr.aria-label]="'Centra sulla mappa ' + labels()[i]"
            (click)="centred.emit(i)"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
              <circle cx="8" cy="8" r="4.5" stroke="currentColor" stroke-width="1.6" />
              <path
                d="M8 .8v3.500M8 11.700v3.500M.8 8h3.500M11.700 8h3.500"
                stroke="currentColor"
                stroke-width="1.6"
              />
              <circle cx="8" cy="8" r="1.200" fill="currentColor" />
            </svg>
          </button>
          <button
            type="button"
            [class]="iconRemove"
            title="Rimuovi"
            [attr.aria-label]="'Rimuovi ' + labels()[i]"
            (click)="removed.emit(i)"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
              <path d="m3.500 3.500 9 9m0-9-9 9" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
        </li>
      }
    </ol>
    <p class="sr-only" aria-live="polite">{{ said() }}</p>
  `,
})
export class PointList {
  readonly points = input.required<Waypoints>();
  /** What each point is in the route, such as how far along; none while it is not known. */
  readonly notes = input<readonly string[]>([]);

  readonly reordered = output<Reorder>();
  /** To be shown in the middle of the map. */
  readonly centred = output<number>();
  readonly removed = output<number>();

  protected readonly icon = `${ICON} border-line bg-white text-navy hover:bg-pearl`;
  protected readonly iconRemove = `${ICON} border-danger-line bg-white text-danger hover:bg-pearl`;
  protected readonly taken = 'relative z-10 rounded-lg shadow-raised';

  protected readonly sign = pointSign;
  protected readonly labels = computed(() =>
    this.points().map((p, i, { length }) =>
      [pointLabel(i, length), p.name].filter(Boolean).join(', '),
    ),
  );

  protected readonly drag = signal<Drag | null>(null);
  /** For screen readers: where a point went. */
  protected readonly said = signal('');

  /** How far each row is from its place: the others make room for the one taken. */
  protected readonly shifts = computed<(string | null)[]>(() => {
    const drag = this.drag();
    return this.points().map((_, i) => {
      if (!drag) {
        return null;
      }
      const { from, to, by, height } = drag;
      const room = i > from && i <= to ? -height : i < from && i >= to ? height : 0;
      return `translateY(${i === from ? by : room}px)`;
    });
  });

  private readonly rows = viewChildren<ElementRef<HTMLElement>>('row');
  private readonly grips = viewChildren<ElementRef<HTMLElement>>('grip');
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The box that scrolls around the list; null when the page does. */
  private box: HTMLElement | null = null;

  /** Where the middle of each row was, in the page, when one was taken. */
  private middles: number[] = [];
  private startY = 0;
  private pointer = { id: -1, y: 0 };
  private frame = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
  }

  protected take(event: PointerEvent, index: number): void {
    if (event.button !== 0 || this.drag() || this.points().length < 2) {
      return;
    }
    // The pointer stays with the row also when it leaves it
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    this.box = this.scrolling();
    const boxes = this.rows().map((row) => row.nativeElement.getBoundingClientRect());
    this.middles = boxes.map((box) => box.top + box.height / 2 + this.scrolled());
    this.pointer = { id: event.pointerId, y: event.clientY };
    this.startY = event.clientY + this.scrolled();
    this.drag.set({ from: index, to: index, by: 0, height: boxes[index].height });
    this.frame = requestAnimationFrame(() => this.scroll());
  }

  protected follow(event: PointerEvent): void {
    if (event.pointerId === this.pointer.id) {
      this.pointer.y = event.clientY;
      this.place();
    }
  }

  protected drop(): void {
    const drag = this.drag();
    this.cancel();
    if (drag && drag.to !== drag.from) {
      this.reorder(drag.from, drag.to);
    }
  }

  protected cancel(): void {
    cancelAnimationFrame(this.frame);
    this.drag.set(null);
  }

  protected key(event: KeyboardEvent, index: number): void {
    if (event.key === 'Escape' && this.drag()) {
      this.cancel();
      return;
    }
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (step === 0 || this.drag()) {
      return;
    }
    // Not the page
    event.preventDefault();
    const to = index + step;
    if (to >= 0 && to < this.points().length) {
      this.reorder(index, to);
      // The row was taken out of the page and put back: it lost the focus
      afterNextRender(() => this.grips()[to]?.nativeElement.focus(), { injector: this.injector });
    }
  }

  private reorder(from: number, to: number): void {
    this.said.set(`Il punto ora è al posto ${to + 1} di ${this.points().length}`);
    this.reordered.emit({ from, to });
  }

  /** Puts the row taken under the pointer, and finds the place it would have. */
  private place(): void {
    const drag = this.drag();
    if (!drag) {
      return;
    }
    const { from } = drag;
    const by = this.pointer.y + this.scrolled() - this.startY;
    const middle = this.middles[from] + by;
    const to = this.middles.filter((other, i) => i !== from && other < middle).length;
    this.drag.set({ ...drag, by, to });
  }

  private scrolled(): number {
    return window.scrollY + (this.box?.scrollTop ?? 0);
  }

  private scrolling(): HTMLElement | null {
    for (let e = this.host.nativeElement.parentElement; e; e = e.parentElement) {
      // The page itself is not one of them
      if (e === document.body) {
        return null;
      }
      if (e.scrollHeight > e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY)) {
        return e;
      }
    }
    return null;
  }

  /** A list longer than the window goes on under a point held at its edge. */
  private scroll(): void {
    const { y } = this.pointer;
    const area = this.box?.getBoundingClientRect();
    const [top, bottom] = [area?.top ?? 0, area?.bottom ?? window.innerHeight];
    // A small box still has a middle where nothing scrolls
    const edge = Math.min(EDGE, (bottom - top) / 4);
    const step = y < top + edge ? -SCROLL_STEP : y > bottom - edge ? SCROLL_STEP : 0;
    // Not before it is moved: the point may have been taken there
    if (step !== 0 && this.drag()?.by) {
      (this.box ?? window).scrollBy(0, step);
      this.place();
    }
    this.frame = requestAnimationFrame(() => this.scroll());
  }
}
