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

import { button, FIELD_LABEL, INPUT } from '../../shared/ui/ui-classes';
import { selectionStats, TrackRange } from '../activities/elevation';
import type { GarminTrack } from '../garmin/garmin.service';
import { EndButtons } from './end-buttons';
import { SegmentPicker } from './segment-picker';
import {
  describeSegmentError,
  formatLength,
  MAX_SEGMENT_NAME,
  MIN_SEGMENT_M,
  suggestedName,
} from './segments.format';
import { SegmentDetail, SegmentsService } from './segments.service';
import { distances, moveEnd } from './stretch';

function same(a: TrackRange | null, b: TrackRange | null): boolean {
  return a?.from === b?.from && a?.to === b?.to;
}

/**
 * "Crea segmento" for a stretch of an activity, chosen on its map or on its elevation
 * profile: guides the choice on the map, asks for a name, suggested from the figures,
 * and says how many passes were found.
 */
@Component({
  selector: 'app-segment-form',
  imports: [EndButtons, RouterLink],
  host: { class: 'block' },
  template: `
    @if (picker.step(); as step) {
      <div [class]="ui.box">
        <p role="status" class="min-w-0 flex-1 text-sm font-bold">
          @if (picker.samePlace()) {
            Quel punto è troppo vicino alla partenza: toccane un altro.
          } @else if (step === 'from') {
            Tocca la partenza del segmento sulla traccia.
          } @else {
            Ora tocca l'arrivo.
          }
        </p>
        <button type="button" [class]="ui.secondary" (click)="picker.close()">Annulla</button>
      </div>
    } @else if (result(); as segment) {
      <div [class]="ui.box">
        <p role="status" class="min-w-0 flex-1 text-sm text-ok">
          Segmento creato:
          {{ segment.passes === 1 ? '1 passaggio trovato' : segment.passes + ' passaggi trovati'
          }}{{ segment.complete ? '.' : ', finora.' }}
          <a [routerLink]="['/segments', segment.id]" class="font-bold underline"
            >Apri il segmento</a
          >
        </p>
        <button type="button" [class]="ui.secondary" (click)="dismiss()">Chiudi</button>
      </div>
    } @else if (range()) {
      @if (tooShort() && !open()) {
        <p class="text-sm text-muted">
          Per creare un segmento scegli un tratto di almeno {{ minLength }} m.
        </p>
      } @else if (!open()) {
        <button type="button" [class]="ui.secondary + ' shadow-raised'" (click)="open.set(true)">
          Crea segmento
        </button>
      } @else {
        <form
          class="flex flex-wrap items-end gap-2 rounded-2xl border border-hairline bg-white p-4"
          (submit)="save($event)"
        >
          <label class="min-w-0 grow {{ ui.fieldLabel }}">
            <span>Nome del segmento</span>
            <input
              #nameInput
              type="text"
              [class]="ui.input"
              [attr.maxlength]="maxName"
              [value]="name()"
              (input)="typed.set($any($event.target).value)"
            />
          </label>
          <button
            type="submit"
            [class]="ui.primary"
            [disabled]="busy() || tooShort() || !name().trim()"
          >
            {{ busy() ? 'Cerco i passaggi…' : 'Salva' }}
          </button>
          <button type="button" [class]="ui.secondary" [disabled]="busy()" (click)="cancel()">
            Annulla
          </button>
          <app-end-buttons
            class="w-full"
            [disabled]="busy()"
            (move)="move($event.end, $event.by)"
          />
          <p class="w-full text-sm text-muted">
            Lungo {{ lengthText() }}.
            @if (tooShort()) {
              Un segmento deve essere lungo almeno {{ minLength }} m.
            }
          </p>
          @if (error(); as message) {
            <p role="alert" class="w-full text-sm text-danger">{{ message }}</p>
          }
        </form>
      }
    } @else if (offer()) {
      <button type="button" [class]="ui.secondary" (click)="picker.toggle()">Crea segmento</button>
    }
  `,
})
export class SegmentForm {
  protected readonly ui = {
    fieldLabel: FIELD_LABEL,
    input: INPUT,
    primary: button('primary'),
    secondary: button('secondary'),
    box: 'flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-white p-3',
  };

  private readonly api = inject(SegmentsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly activityId = input.required<number>();
  readonly track = input.required<GarminTrack>();
  /** Offers to choose a stretch while there is none. */
  readonly offer = input(false);
  readonly created = output<SegmentDetail>();

  protected readonly picker = inject(SegmentPicker);
  /** The stretch selected, as track indexes; null while there is none. */
  protected readonly range = this.picker.range;
  protected readonly minLength = MIN_SEGMENT_M;
  protected readonly maxName = MAX_SEGMENT_NAME;
  protected readonly open = this.picker.writing;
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
  protected readonly lengthText = computed(() => formatLength(this.length()));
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

  protected move(end: keyof TrackRange, by: number): void {
    const range = this.range();
    if (range) {
      this.range.set(moveEnd(distances(this.track()), range, end, by));
    }
  }

  protected dismiss(): void {
    this.last.set(null);
    this.picker.close();
  }

  protected cancel(): void {
    this.picker.cancel();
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
