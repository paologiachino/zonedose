import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';

import { button, FIELD_LABEL, INPUT } from '../../shared/ui/ui-classes';
import { describePoiError, MAX_POI_NAME, MAX_POI_NOTE } from './poi.format';
import { PhotosAndPosts } from '../attachments/photos-and-posts';
import type { Poi, PoiKind } from './poi.service';
import { KIND_NAMES, PoiStore } from './poi.store';

/** A place of the map, to save. */
export interface NewPlace {
  at: readonly [number, number];
  /** Metres, if known. */
  altitude: number | null;
}

/**
 * Saves a place among one's own, with a name, or changes one of them. With a change come its photos
 * and posts too, from the AttachmentsStore of what holds the form.
 */
@Component({
  selector: 'app-poi-form',
  imports: [PhotosAndPosts],
  host: { class: 'flex flex-col gap-3' },
  template: `
    <form
      [attr.aria-label]="existing() ? 'Modifica il POI' : 'Nuovo POI'"
      class="flex flex-col gap-3 rounded-2xl border border-hairline bg-white p-4"
      (submit)="save($event)"
    >
      <label [class]="ui.label">
        <span>Nome del POI</span>
        <input
          type="text"
          name="poi-name"
          [class]="ui.input"
          [attr.maxlength]="maxName"
          [value]="name()"
          (input)="name.set($any($event.target).value)"
        />
      </label>
      <label [class]="ui.label">
        <span>Tipo</span>
        <select name="poi-kind" [class]="ui.input" (change)="kind.set($any($event.target).value)">
          @for (k of kinds; track k.id) {
            <option [value]="k.id" [selected]="k.id === kind()">{{ k.label }}</option>
          }
        </select>
      </label>
      @if (kind() === 'home') {
        <p class="-mt-1 text-sm text-muted">Casa resta privata: nessun altro la può vedere.</p>
      }
      <label [class]="ui.label">
        <span>Nota <span class="font-normal text-muted">(la vedi solo tu)</span></span>
        <textarea
          name="poi-note"
          rows="2"
          [class]="ui.input"
          [attr.maxlength]="maxNote"
          [value]="note()"
          (input)="note.set($any($event.target).value)"
        ></textarea>
      </label>
      @if (error(); as message) {
        <p role="alert" class="text-sm text-danger">{{ message }}</p>
      }
      <div class="flex flex-wrap gap-2">
        <button type="submit" [class]="ui.primary" [disabled]="busy() || !name().trim()">
          {{ busy() ? 'Salvo…' : 'Salva POI' }}
        </button>
        <button type="button" [class]="ui.secondary" (click)="closed.emit()">Annulla</button>
      </div>
    </form>
    <!-- Not in the form: captions and posts have forms of their own -->
    @if (existing()) {
      <section
        aria-label="Foto e post"
        class="flex flex-col gap-2 rounded-2xl border border-hairline bg-white p-4"
      >
        <h3 class="text-sm font-bold">Foto e post</h3>
        <p class="text-sm text-muted">Si salvano subito, senza premere «Salva POI».</p>
        <app-photos-and-posts columns="grid-cols-4 sm:grid-cols-6" />
      </section>
    }
  `,
})
export class PoiForm {
  private readonly store = inject(PoiStore);

  readonly target = input.required<NewPlace | Poi>();
  /** Saved, with this name. */
  readonly saved = output<string>();
  readonly closed = output<void>();

  protected readonly existing = computed(() => {
    const target = this.target();
    return 'id' in target ? target : null;
  });
  /** What is written stays when only the altitude arrives, and goes with another place. */
  private readonly which = computed(() => {
    const target = this.target();
    return 'id' in target ? String(target.id) : target.at.join();
  });
  private readonly initial = <T>(read: (poi: Poi | null) => T) =>
    linkedSignal<string, T>({
      source: this.which,
      computation: () => untracked(() => read(this.existing())),
    });
  protected readonly name = this.initial((p) => p?.name ?? '');
  protected readonly kind = this.initial<PoiKind>((p) => p?.kind ?? 'destination');
  protected readonly note = this.initial((p) => p?.note ?? '');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly kinds = Object.entries(KIND_NAMES).map(([id, label]) => ({ id, label }));
  protected readonly maxName = MAX_POI_NAME;
  protected readonly maxNote = MAX_POI_NOTE;
  protected readonly ui = {
    input: INPUT,
    label: FIELD_LABEL,
    primary: button('primary'),
    secondary: button('secondary'),
  };

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.name().trim();
    if (!name || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const written = { name, kind: this.kind(), note: this.note().trim() || null };
      const target = this.target();
      if ('id' in target) {
        await this.store.change(target.id, {
          ...written,
          // One shared until now is taken back
          shared: target.shared && written.kind !== 'home',
        });
      } else {
        const [lon, lat] = target.at;
        await this.store.save({
          ...written,
          lon,
          lat,
          altitude_m: target.altitude,
          osm_ref: null,
        });
      }
      this.saved.emit(name);
    } catch (error) {
      this.error.set(describePoiError(error, this.existing() ? 'change' : 'save'));
    } finally {
      this.busy.set(false);
    }
  }
}
