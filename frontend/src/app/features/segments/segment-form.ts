import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { selectionStats, TrackRange } from '../activities/elevation';
import type { GarminTrack } from '../garmin/garmin.service';
import {
  describeSegmentError,
  MAX_SEGMENT_NAME,
  MIN_SEGMENT_M,
  suggestedName,
} from './segments.format';
import { SegmentDetail, SegmentsService } from './segments.service';

function same(a: TrackRange | null, b: TrackRange | null): boolean {
  return a?.from === b?.from && a?.to === b?.to;
}

/**
 * "Crea segmento" for the stretch selected on an activity's elevation profile:
 * asks for a name, suggested from the figures, and says how many passes were found.
 */
@Component({
  selector: 'app-segment-form',
  imports: [RouterLink],
  template: `
    @if (result(); as segment) {
      <p
        role="status"
        class="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
      >
        Segmento creato:
        {{ segment.passes === 1 ? '1 passaggio trovato' : segment.passes + ' passaggi trovati'
        }}{{ segment.complete ? '.' : ', finora.' }}
        <a [routerLink]="['/segments', segment.id]" class="font-medium underline"
          >Apri il segmento</a
        >
      </p>
    } @else if (range()) {
      @if (tooShort()) {
        <p class="text-sm text-slate-500">
          Per creare un segmento scegli un tratto di almeno {{ minLength }} m.
        </p>
      } @else if (!open()) {
        <button
          type="button"
          class="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
          (click)="open.set(true)"
        >
          Crea segmento
        </button>
      } @else {
        <form
          class="flex flex-wrap items-end gap-2 rounded-md border border-slate-200 bg-white p-3"
          (submit)="save($event)"
        >
          <label class="flex min-w-0 grow flex-col gap-1 text-sm">
            <span class="text-slate-600">Nome del segmento</span>
            <input
              #nameInput
              type="text"
              class="rounded-md border border-slate-300 px-2 py-1.5"
              [attr.maxlength]="maxName"
              [value]="name()"
              (input)="typed.set($any($event.target).value)"
            />
          </label>
          <button
            type="submit"
            class="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            [disabled]="busy() || !name().trim()"
          >
            {{ busy() ? 'Cerco i passaggi…' : 'Salva' }}
          </button>
          <button
            type="button"
            class="rounded-md border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50"
            [disabled]="busy()"
            (click)="cancel()"
          >
            Annulla
          </button>
          @if (error(); as message) {
            <p role="alert" class="w-full text-sm text-red-700">{{ message }}</p>
          }
        </form>
      }
    }
  `,
})
export class SegmentForm {
  private readonly api = inject(SegmentsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly activityId = input.required<number>();
  readonly track = input.required<GarminTrack>();
  /** The stretch selected, as track indexes; null while there is none. */
  readonly range = input.required<TrackRange | null>();
  readonly created = output<SegmentDetail>();

  protected readonly minLength = MIN_SEGMENT_M;
  protected readonly maxName = MAX_SEGMENT_NAME;
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The name the person typed; until then the suggestion follows the stretch. */
  protected readonly typed = signal<string | null>(null);
  private readonly last = signal<{ range: TrackRange; segment: SegmentDetail } | null>(null);

  /** The segment just created, until another stretch is selected. */
  protected readonly result = computed(() => {
    const last = this.last();
    const range = this.range();
    return last && (range === null || same(range, last.range)) ? last.segment : null;
  });

  private readonly length = computed(() => {
    const range = this.range();
    return range ? selectionStats(this.track(), range).distance_m : 0;
  });
  protected readonly tooShort = computed(() => this.length() < MIN_SEGMENT_M);

  protected readonly name = computed(() => {
    const typed = this.typed();
    const range = this.range();
    if (typed !== null || !range) {
      return typed ?? '';
    }
    // The average grade as the backend works it out: from the ends alone
    const start = this.track().altitude_m[range.from] ?? null;
    const end = this.track().altitude_m[range.to] ?? null;
    const length = this.length();
    const grade =
      start !== null && end !== null && length > 0 ? (100 * (end - start)) / length : null;
    return suggestedName(length, grade);
  });

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    // The button that had the focus is gone once the form is open
    effect(() => this.nameInput()?.nativeElement.focus());
    // An error is about the stretch it came from
    effect(() => {
      this.range();
      this.error.set(null);
    });
  }

  protected cancel(): void {
    this.open.set(false);
    this.typed.set(null);
    this.error.set(null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const range = this.range();
    const name = this.name().trim();
    if (!range || !name || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const segment = await this.api.create({
        activity_id: this.activityId(),
        from: range.from,
        to: range.to,
        name,
      });
      this.last.set({ range, segment });
      this.open.set(false);
      this.typed.set(null);
      // Nobody listens once the page was left
      if (!this.destroyRef.destroyed) {
        this.created.emit(segment);
      }
    } catch (error) {
      this.error.set(describeSegmentError(error, 'create'));
    } finally {
      this.busy.set(false);
    }
  }
}
