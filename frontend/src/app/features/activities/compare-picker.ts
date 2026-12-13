import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, OnDestroy, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SEARCH_DELAY_MS } from '../../shared/search';
import {
  describeGarminError,
  GarminActivity,
  GarminService,
  GarminSimilarActivity,
  GarminSport,
  Sport,
} from '../garmin/garmin.service';
import { compareQuery } from './compare';
import { formatDistance, formatDuration, SPORT_LABELS } from './format';

/** How many activities the panel lists at once. */
const PICK_LIMIT = 20;

/**
 * "Confronta con…" on an activity page: the suggestions of the backend (same
 * sport, same route first), or any activity found by name or sport. Nothing
 * is asked until the panel opens. The links put the newer activity as `a`.
 */
@Component({
  selector: 'app-compare-picker',
  imports: [DatePipe, RouterLink],
  template: `
    <button
      type="button"
      class="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
    >
      Confronta con…
    </button>
    @if (open()) {
      <div class="mt-2 flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-3">
        <input
          type="search"
          placeholder="Cerca per nome"
          aria-label="Cerca un'attività per nome"
          class="rounded-md border border-slate-300 px-2 py-1 text-sm"
          [value]="text()"
          (input)="search($any($event.target).value)"
        />
        <div class="flex flex-wrap gap-2 text-sm">
          <button
            type="button"
            class="rounded-full border px-2.5 py-0.5"
            [class.bg-indigo-600]="!filtering()"
            [class.text-white]="!filtering()"
            [attr.aria-pressed]="!filtering()"
            (click)="reset()"
          >
            Suggerite
          </button>
          @for (s of sports(); track s.sport) {
            <button
              type="button"
              class="rounded-full border px-2.5 py-0.5"
              [class.bg-indigo-600]="sport() === s.sport"
              [class.text-white]="sport() === s.sport"
              [attr.aria-pressed]="sport() === s.sport"
              (click)="pickSport(s.sport)"
            >
              {{ sportLabels[s.sport] }}
            </button>
          }
        </div>
        <a
          routerLink="/activities"
          [queryParams]="{ compare: activity().id }"
          class="self-start text-sm text-indigo-700 hover:underline"
          >Scegli un'altra attività</a
        >
        @if (error(); as message) {
          <p role="alert" class="text-sm text-red-800">{{ message }}</p>
        }
        @if (loading()) {
          <p class="text-sm text-slate-500">Caricamento…</p>
        } @else if (items().length === 0) {
          <p class="text-sm text-slate-500">Nessuna attività da confrontare.</p>
        } @else {
          <ul class="flex flex-col divide-y divide-slate-100">
            @for (item of items(); track item.id) {
              <li>
                <a
                  routerLink="/activities/compare"
                  [queryParams]="query(item)"
                  class="flex flex-wrap items-baseline justify-between gap-2 py-1.5 text-sm hover:bg-slate-50"
                >
                  <span>
                    <span class="font-medium">{{ item.name ?? 'Attività' }}</span>
                    @if (item.same_route) {
                      <span class="ml-1 rounded bg-emerald-100 px-1.5 text-xs text-emerald-800"
                        >stesso percorso</span
                      >
                    }
                  </span>
                  <span class="text-slate-500">
                    {{ item.start_time | date: 'd MMM y' }} · {{ distance(item.distance_m) }} ·
                    {{ duration(item.duration_s) }}
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      </div>
    }
  `,
})
export class ComparePicker implements OnDestroy {
  private readonly api = inject(GarminService);

  /** The activity of the page, compared with the one picked. */
  readonly activity = input.required<GarminActivity>();

  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly sports = signal<GarminSport[]>([]);
  protected readonly text = signal('');
  protected readonly sport = signal<Sport | null>(null);
  private readonly suggestions = signal<GarminSimilarActivity[]>([]);
  private readonly found = signal<GarminActivity[]>([]);

  protected readonly sportLabels = SPORT_LABELS;
  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;

  protected readonly filtering = computed(() => this.text() !== '' || this.sport() !== null);
  /** What the panel lists: search results while filtering, else the suggestions; never this activity. */
  protected readonly items = computed<(GarminActivity & { same_route?: boolean })[]>(() =>
    (this.filtering() ? this.found() : this.suggestions())
      .filter((a) => a.id !== this.activity().id)
      .slice(0, PICK_LIMIT),
  );

  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  /** Answers to an older request are dropped. */
  private request = 0;

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
  }

  protected query(item: GarminActivity): { a: number; b: number } {
    return compareQuery(this.activity(), item);
  }

  protected async toggle(): Promise<void> {
    this.open.update((o) => !o);
    if (!this.open() || this.sports().length > 0) {
      return;
    }
    await this.run(async () => {
      const [similar, sports] = await Promise.all([
        this.api.similar(this.activity().id, PICK_LIMIT),
        this.api.sports(),
      ]);
      this.suggestions.set(similar);
      this.sports.set(sports);
    });
  }

  protected search(text: string): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.text.set(text.trim());
      void this.find();
    }, SEARCH_DELAY_MS);
  }

  protected pickSport(sport: Sport): void {
    this.sport.set(this.sport() === sport ? null : sport);
    void this.find();
  }

  protected reset(): void {
    clearTimeout(this.searchTimer);
    this.sport.set(null);
    this.text.set('');
    this.request++;
    this.loading.set(false);
  }

  private async find(): Promise<void> {
    if (!this.filtering()) {
      this.reset();
      return;
    }
    await this.run(async (isLatest) => {
      // One more than shown: this activity may be among them
      const list = await this.api.activities(PICK_LIMIT + 1, undefined, {
        q: this.text() || undefined,
        sport: this.sport() ?? undefined,
      });
      if (isLatest()) {
        this.found.set(list);
      }
    });
  }

  private async run(work: (isLatest: () => boolean) => Promise<void>): Promise<void> {
    const id = ++this.request;
    const isLatest = () => id === this.request;
    this.loading.set(true);
    this.error.set(null);
    try {
      await work(isLatest);
    } catch (error) {
      if (isLatest()) {
        this.error.set(describeGarminError(error, 'load'));
      }
    } finally {
      if (isLatest()) {
        this.loading.set(false);
      }
    }
  }
}
