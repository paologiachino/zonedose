import { Component, inject, output, signal } from '@angular/core';

import { button, FIELD_LABEL, INPUT } from '../../shared/ui/ui-classes';
import { describeAttachmentError, MAX_TITLE } from './attachments.service';
import { AttachmentsStore } from './attachments.store';

/** Adds a reference to a post of Instagram: its address and a title. */
@Component({
  selector: 'app-post-form',
  host: { class: 'block' },
  template: `
    <form
      aria-label="Nuovo post"
      class="flex flex-col gap-3 rounded-2xl border border-hairline bg-white p-4"
      (submit)="save($event)"
    >
      <label [class]="ui.label">
        Indirizzo del post o del reel
        <input
          type="text"
          inputmode="url"
          autocomplete="off"
          name="post-url"
          placeholder="https://www.instagram.com/p/…"
          [class]="ui.input"
          [value]="url()"
          (input)="url.set($any($event.target).value)"
        />
      </label>
      <label [class]="ui.label">
        Titolo
        <input
          type="text"
          name="post-title"
          [class]="ui.input"
          [attr.maxlength]="maxTitle"
          [value]="title()"
          (input)="title.set($any($event.target).value)"
        />
      </label>
      @if (error(); as message) {
        <p role="alert" class="text-sm text-danger">{{ message }}</p>
      }
      <div class="flex flex-wrap gap-2">
        <button
          type="submit"
          [class]="ui.primary"
          [disabled]="busy() || !url().trim() || !title().trim()"
        >
          {{ busy() ? 'Salvo…' : 'Salva post' }}
        </button>
        <button type="button" [class]="ui.secondary" (click)="closed.emit()">Annulla</button>
      </div>
    </form>
  `,
})
export class PostForm {
  private readonly store = inject(AttachmentsStore);

  /** Saved, or given up. */
  readonly closed = output<void>();

  protected readonly url = signal('');
  protected readonly title = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly maxTitle = MAX_TITLE;
  protected readonly ui = {
    label: FIELD_LABEL,
    input: INPUT,
    primary: button('primary'),
    secondary: button('secondary'),
  };

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.store.addPost(this.url().trim(), this.title().trim());
      this.closed.emit();
    } catch (error) {
      this.error.set(describeAttachmentError(error, 'post'));
    } finally {
      this.busy.set(false);
    }
  }
}
