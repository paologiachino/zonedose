import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  model,
  signal,
  viewChild,
} from '@angular/core';

import { FIELD_LABEL, INPUT } from '../../shared/ui/ui-classes';
import { routeKind } from './routes.format';
import type { RouteSport } from './routes.service';
import { SportIcon } from '../../shared/ui/sport-icon';

interface Kind {
  sport: RouteSport;
  type: string | null;
}

const kinds = (sport: RouteSport, ...types: (string | null)[]): Kind[] =>
  types.map((type) => ({ sport, type }));

/** Every sport with its types, in the groups a person looks for them in. */
const GROUPS: readonly { label: string; kinds: readonly Kind[] }[] = [
  {
    label: 'Bici',
    kinds: kinds(
      'cycling',
      null,
      'road_biking',
      'gravel_cycling',
      'mountain_biking',
      'e_bike_fitness',
    ),
  },
  {
    label: 'A piedi',
    kinds: [
      ...kinds('hiking', null),
      ...kinds('other', 'walking', 'street_running', 'trail_running', 'snow_shoe'),
    ],
  },
  {
    label: 'Sci',
    kinds: [
      ...kinds('cross_country_skiing', null, 'cross_country_classic_skiing', 'skate_skiing'),
      ...kinds('other', 'backcountry_skiing'),
    ],
  },
  { label: 'Altro', kinds: kinds('other', null) },
];
const ENTRIES = GROUPS.flatMap((g) => g.kinds);

let count = 0;

/**
 * The sport of a route and which kind of it, in one menu: the browser's own
 * has no room for the icons. The focus stays on the button, which says what
 * the arrows are on; the list is over the page (a popover), or the box that
 * scrolls would cut it.
 */
@Component({
  selector: 'app-route-sport',
  imports: [SportIcon],
  host: {
    class: 'block min-w-0',
    '(window:resize)': 'close()',
  },
  template: `
    <div [class]="ui.label">
      <span [id]="id + '-label'">Sport</span>
      <button
        #button
        type="button"
        role="combobox"
        name="route-sport"
        aria-haspopup="listbox"
        class="flex min-h-11 cursor-pointer items-center gap-2.5 text-left"
        [class]="ui.input"
        [id]="id"
        [attr.aria-labelledby]="id + '-label ' + id"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="open() ? id + '-list' : null"
        [attr.aria-activedescendant]="open() ? id + '-' + active() : null"
        (click)="open() ? close() : show()"
        (keydown)="press($event)"
        (blur)="close()"
      >
        @if (sport(); as s) {
          <app-sport-icon [sport]="s" [type]="type()" />
        }
        <span class="min-w-0 flex-1 truncate font-normal">{{ chosen() }}</span>
        <svg aria-hidden="true" viewBox="0 0 16 16" class="h-3.5 w-3.5 shrink-0" fill="none">
          <path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="2" />
        </svg>
      </button>
    </div>
    @if (open()) {
      <div
        #list
        popover="manual"
        role="listbox"
        class="fixed inset-auto m-0 overflow-y-auto rounded-xl border border-line bg-white p-1.5 text-navy shadow-raised"
        [id]="id + '-list'"
        [attr.aria-labelledby]="id + '-label'"
        [style]="place()"
        (mousedown)="$event.preventDefault()"
      >
        @for (g of groups; track g.label) {
          <div role="group" [attr.aria-label]="g.label">
            <p aria-hidden="true" class="px-2.5 pt-2 pb-1 text-xs font-bold text-muted">
              {{ g.label }}
            </p>
            @for (k of g.kinds; track k) {
              @let n = entries.indexOf(k);
              <!-- The keys are those of the button -->
              <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
              <div
                role="option"
                class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[15px]"
                [class.bg-pearl]="n === active()"
                [class.font-bold]="n === current()"
                [id]="id + '-' + n"
                [attr.aria-selected]="n === current()"
                (pointermove)="active.set(n)"
                (click)="choose(k)"
              >
                <app-sport-icon [sport]="k.sport" [type]="k.type" />
                {{ name(k) }}
              </div>
            }
          </div>
        }
      </div>
    }
  `,
})
export class RouteSportFields {
  private readonly injector = inject(Injector);

  readonly sport = model<RouteSport | null>(null);
  /** Null when not said. */
  readonly type = model<string | null>(null);

  protected readonly ui = { label: FIELD_LABEL, input: INPUT };
  protected readonly id = `route-sport-${++count}`;
  protected readonly groups = GROUPS;
  protected readonly entries = ENTRIES;
  protected readonly name = routeKind;

  protected readonly open = signal(false);
  protected readonly active = signal(0);
  protected readonly place = signal('');
  protected readonly current = computed(() =>
    ENTRIES.findIndex((k) => k.sport === this.sport() && k.type === this.type()),
  );
  protected readonly chosen = computed(() => {
    const sport = this.sport();
    return sport ? routeKind({ sport, type: this.type() }) : 'Scegli lo sport';
  });

  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  constructor() {
    // The list does not follow what scrolls: closed, as the browser's own menus do. While it goes
    // down the page, or that of a box inside it would not be heard.
    const scrolled = (event: Event) => {
      if (event.target !== this.list()?.nativeElement) {
        this.close();
      }
    };
    document.addEventListener('scroll', scrolled, true);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', scrolled, true));
  }

  protected show(): void {
    const box = this.button().nativeElement.getBoundingClientRect();
    const [above, below] = [box.top - 12, innerHeight - box.bottom - 12];
    const down = below >= 320 || below >= above;
    this.place.set(
      [
        `left: ${box.left}px`,
        `width: ${box.width}px`,
        down ? `top: ${box.bottom + 4}px` : `bottom: ${innerHeight - box.top + 4}px`,
        `max-height: ${Math.min(down ? below : above, 560)}px`,
      ].join('; '),
    );
    this.active.set(Math.max(this.current(), 0));
    this.open.set(true);
    afterNextRender(
      () => {
        this.list()?.nativeElement.showPopover?.();
        this.reveal();
      },
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.open.set(false);
  }

  protected choose({ sport, type }: Kind): void {
    this.sport.set(sport);
    this.type.set(type);
    this.close();
  }

  protected press(event: KeyboardEvent): void {
    const { key } = event;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (!this.open()) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        this.show();
      }
      return;
    }
    const last = ENTRIES.length - 1;
    const at = this.active();
    if (key === 'Enter' || key === ' ') {
      this.choose(ENTRIES[at]);
    } else if (key === 'Escape') {
      // Only the menu, not what it is in
      event.stopPropagation();
      this.close();
    } else if (key === 'ArrowDown') {
      this.go(Math.min(at + 1, last));
    } else if (key === 'ArrowUp') {
      this.go(Math.max(at - 1, 0));
    } else if (key === 'Home') {
      this.go(0);
    } else if (key === 'End') {
      this.go(last);
    } else if (key.length === 1) {
      // The next one that starts with the letter
      const letter = key.toLowerCase();
      const next = ENTRIES.map((_, i) => (at + 1 + i) % ENTRIES.length).find((i) =>
        routeKind(ENTRIES[i]).toLowerCase().startsWith(letter),
      );
      this.go(next ?? at);
    } else {
      return;
    }
    event.preventDefault();
  }

  private go(index: number): void {
    this.active.set(index);
    this.reveal();
  }

  private reveal(): void {
    this.list()
      ?.nativeElement.querySelector(`#${this.id}-${this.active()}`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }
}
