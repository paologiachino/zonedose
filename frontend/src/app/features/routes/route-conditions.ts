import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';

import { ChipGroup, OptionValue } from '../../shared/ui/chip-group';
import { button, LINK } from '../../shared/ui/ui-classes';
import { KINDS, placeReport, PlaceReport } from './conditions.format';
import { ConditionsStore } from './conditions.store';
import { StationRefresh } from './station-refresh';

type View = 'cards' | 'table';

const VIEW_KEY = 'zonedose.route-conditions';

/** In the places opened, the table: it opens as a whole. */
const TABLE = -1;

/**
 * The weather measured near a route, as a card for each place or as a table. It loads on its
 * own, so the page never waits for it, and draws nothing where there is no weather service.
 */
@Component({
  selector: 'app-route-conditions',
  imports: [ChipGroup, NgTemplateOutlet, StationRefresh],
  host: { class: 'block empty:hidden' },
  templateUrl: './route-conditions.html',
})
export class RouteConditionsView {
  protected readonly store = inject(ConditionsStore);

  readonly routeId = input.required<number>();

  protected readonly views = [
    { value: 'cards', label: 'Schede' },
    { value: 'table', label: 'Tabella' },
  ] as const;
  protected readonly view = signal<View>(readView());
  /** What was opened: the places by position, or the table. */
  private readonly open = signal<ReadonlySet<number>>(new Set());

  /** Everything measured, also what is not shown until asked for. */
  private readonly reports = computed(() => this.report(() => true));

  protected readonly cards = computed(() => {
    const open = (index: number) => this.open().has(index);
    return this.report(open).map((place, index) => {
      const all = this.reports()[index].rows;
      return {
        ...place,
        open: open(index),
        /** What one looks for first. */
        temperature: place.rows.find((row) => row.kind === 'temperature'),
        rows: place.rows.filter((row) => row.kind !== 'temperature'),
        hasMore: all.some((row) => row.more),
        noData: all.length === 0,
      };
    });
  });

  protected readonly table = computed(() => {
    const open = this.open().has(TABLE);
    const places = this.report(() => open);
    const all = this.reports().flatMap((place) => place.rows);
    return {
      places,
      open,
      hasMore: all.some((row) => row.more),
      noData: all.length === 0,
      rows: KINDS.map((kind) => {
        const cells = places.map((place) => place.rows.find((row) => row.kind === kind) ?? null);
        return { kind, label: cells.find((cell) => cell !== null)?.label, cells };
      }).filter((row) => row.label !== undefined),
      stations: this.store
        .stations()
        .filter(({ id }) => places.some((place) => place.stations.some((s) => s.id === id))),
    };
  });

  private readonly numbers = computed(
    () => new Map(this.store.stations().map(({ id, number }) => [id, number])),
  );

  protected readonly source = computed(() => this.store.answer()?.source);
  protected readonly tableIndex = TABLE;
  protected readonly ui = {
    link: LINK,
    secondary: button('secondary'),
    number:
      'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-navy text-[11px] font-bold text-white',
  };

  constructor() {
    effect(() => {
      const id = this.routeId();
      untracked(() => {
        this.open.set(new Set());
        this.store.show(id);
      });
    });
  }

  private report(open: (index: number) => boolean): PlaceReport[] {
    const points = this.store.answer()?.points ?? [];
    return points.map((place, index) => placeReport(place, this.store.now(), open(index)));
  }

  protected numberOf(station: number): number | undefined {
    return this.numbers().get(station);
  }

  protected choose(view: OptionValue): void {
    this.view.set(view === 'table' ? 'table' : 'cards');
    writeView(this.view());
  }

  protected toggle(index: number): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (!next.delete(index)) {
        next.add(index);
      }
      return next;
    });
  }
}

// localStorage can be unavailable (private mode, blocked storage): the cards then come back
// at the next route.
function readView(): View {
  try {
    return globalThis.localStorage?.getItem(VIEW_KEY) === 'table' ? 'table' : 'cards';
  } catch {
    return 'cards';
  }
}

function writeView(view: View): void {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view);
  } catch {
    // see readView
  }
}
