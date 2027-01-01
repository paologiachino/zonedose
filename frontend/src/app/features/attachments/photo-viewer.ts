import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { Confirm } from '../../core/confirm';
import { button, INPUT } from '../../shared/ui/ui-classes';
import { describeAttachmentError, MAX_CAPTION, photoUrl } from './attachments.service';
import { AttachmentsStore } from './attachments.store';

/**
 * The photos one at a time, as large as the window. The browser's own dialog: it keeps the focus
 * inside, closes with Esc and gives the focus back.
 */
@Component({
  selector: 'app-photo-viewer',
  host: { '(keydown)': 'turn($event)' },
  template: `
    <dialog
      #dialog
      aria-label="Foto"
      class="m-0 h-dvh max-h-none w-screen max-w-none bg-navy text-white backdrop:bg-navy"
      (close)="closed.emit()"
    >
      @if (photo(); as p) {
        <div class="flex h-full flex-col">
          <div class="flex items-center justify-between gap-3 px-3.5 py-2">
            <p aria-live="polite" class="text-sm font-bold">
              {{ index() + 1 }} di {{ store.photos().length }}
            </p>
            <button type="button" [class]="ui.button" (click)="dialog.close()">Chiudi</button>
          </div>
          <div class="relative min-h-0 flex-1">
            <!-- One element for each photo: the one before does not stay while the next comes -->
            @for (shown of [p]; track shown.id) {
              <img
                class="h-full w-full object-contain"
                [src]="url(shown.id)"
                [alt]="shown.caption ?? 'Foto ' + (index() + 1)"
                (error)="broken.set(shown.id)"
              />
            }
            @if (broken() === p.id) {
              <p
                role="alert"
                class="absolute inset-0 flex items-center justify-center bg-navy p-6 text-center"
              >
                Non riesco a caricare questa foto. Riprova tra poco.
              </p>
            }
            @if (store.photos().length > 1) {
              <button
                type="button"
                aria-label="Foto precedente"
                [class]="ui.arrow + ' left-2'"
                (click)="go(-1)"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" class="h-5 w-5" fill="none">
                  <path d="m10 3-5 5 5 5" stroke="currentColor" stroke-width="2" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="Foto successiva"
                [class]="ui.arrow + ' right-2'"
                (click)="go(1)"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" class="h-5 w-5" fill="none">
                  <path d="m6 3 5 5-5 5" stroke="currentColor" stroke-width="2" />
                </svg>
              </button>
            }
          </div>
          <div class="mx-auto flex w-full max-w-3xl flex-col gap-2 px-3.5 py-3">
            @if (writing()) {
              <form class="flex flex-wrap items-end gap-2" (submit)="save($event, field.value)">
                <label class="flex min-w-0 flex-1 basis-60 flex-col gap-1.5 text-[13px] font-bold">
                  Didascalia
                  <input
                    #field
                    type="text"
                    name="caption"
                    [class]="ui.input"
                    [attr.maxlength]="maxCaption"
                    [value]="p.caption ?? ''"
                  />
                </label>
                <button type="submit" [class]="ui.button" [disabled]="busy()">Salva</button>
                <button type="button" [class]="ui.button" (click)="writing.set(false)">
                  Annulla
                </button>
              </form>
            } @else {
              @if (p.caption) {
                <p class="wrap-break-word">{{ p.caption }}</p>
              }
              @if (!readonly()) {
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    [class]="ui.button"
                    [disabled]="busy()"
                    (click)="writing.set(true)"
                  >
                    {{ p.caption ? 'Modifica didascalia' : 'Scrivi didascalia' }}
                  </button>
                  <button type="button" [class]="ui.button" [disabled]="busy()" (click)="remove()">
                    Elimina foto
                  </button>
                </div>
              }
            }
            @if (error(); as message) {
              <p role="alert" class="text-sm text-coral-soft">{{ message }}</p>
            }
          </div>
        </div>
      }
    </dialog>
  `,
})
export class PhotoViewer {
  protected readonly store = inject(AttachmentsStore);
  private readonly confirm = inject(Confirm);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** The place in the list of the photo to start from. */
  readonly start = input.required<number>();
  /** Only to look at. */
  readonly readonly = input(false);
  readonly closed = output<void>();

  protected readonly index = linkedSignal(() => this.start());
  protected readonly photo = computed(() => this.store.photos().at(this.index()));
  private readonly id = computed(() => this.photo()?.id);
  // Of this photo: another starts afresh
  protected readonly writing = linkedSignal({ source: this.id, computation: () => false });
  protected readonly error = linkedSignal<number | undefined, string | null>({
    source: this.id,
    computation: () => null,
  });
  protected readonly busy = signal(false);
  /** The photo that could not be loaded. */
  protected readonly broken = signal<number | null>(null);

  protected readonly maxCaption = MAX_CAPTION;
  protected readonly ui = {
    button: button('on-navy'),
    input: INPUT,
    arrow:
      'absolute top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-navy/70 hover:bg-navy focus-visible:outline-2 focus-visible:outline-white',
  };

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected url(id: number): string {
    return photoUrl(id, 'whole');
  }

  /** After the last comes the first. */
  protected go(step: 1 | -1): void {
    const count = this.store.photos().length;
    if (!this.busy()) {
      this.index.update((i) => (i + step + count) % count);
    }
  }

  protected turn(event: KeyboardEvent): void {
    // In the caption the arrows move the cursor
    if (this.writing() || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) {
      return;
    }
    event.preventDefault();
    this.go(event.key === 'ArrowLeft' ? -1 : 1);
  }

  protected async save(event: Event, caption: string): Promise<void> {
    event.preventDefault();
    const photo = this.photo()!;
    if (await this.act('caption', () => this.store.setCaption(photo.id, caption.trim() || null))) {
      this.writing.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const photo = this.photo()!;
    if (!this.confirm.ask('Eliminare questa foto? Non si può annullare.')) {
      return;
    }
    if (await this.act('remove', () => this.store.removePhoto(photo.id))) {
      const left = this.store.photos().length;
      if (left === 0) {
        this.dialog().nativeElement.close();
      } else {
        this.index.update((i) => Math.min(i, left - 1));
      }
    }
  }

  /** Whether it was done. */
  private async act(action: 'caption' | 'remove', work: () => Promise<void>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await work();
      return true;
    } catch (error) {
      this.error.set(describeAttachmentError(error, action));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
