import { Component, inject, input, linkedSignal, output } from '@angular/core';

import { Confirm } from '../../core/confirm';
import { button } from '../../shared/ui/ui-classes';
import { AttachmentsService } from '../attachments/attachments.service';
import { describePoiError } from './poi.format';
import type { Poi } from './poi.service';
import { PoiStore } from './poi.store';

/** What a person can do with one of their own, in its card and in the list. */
@Component({
  selector: 'app-poi-actions',
  host: { class: 'flex flex-wrap items-center gap-2' },
  template: `
    <button type="button" [class]="ui.secondary" [disabled]="busy()" (click)="edit.emit()">
      Modifica
    </button>
    @if (poi().kind !== 'home') {
      <button type="button" [class]="ui.secondary" [disabled]="busy()" (click)="share()">
        {{ poi().shared ? 'Rendi privato' : 'Condividi' }}
      </button>
    }
    <button type="button" [class]="ui.danger" [disabled]="busy()" (click)="remove()">
      Elimina
    </button>
    @if (error(); as message) {
      <p role="alert" class="w-full text-sm text-danger">{{ message }}</p>
    }
  `,
})
export class PoiActions {
  private readonly store = inject(PoiStore);
  private readonly confirm = inject(Confirm);
  private readonly attachments = inject(AttachmentsService);

  readonly poi = input.required<Poi>();
  readonly edit = output<void>();
  readonly removed = output<void>();

  protected readonly busy = linkedSignal({ source: () => this.poi().id, computation: () => false });
  protected readonly error = linkedSignal<number, string | null>({
    source: () => this.poi().id,
    computation: () => null,
  });
  protected readonly ui = { secondary: button('secondary'), danger: button('danger') };

  protected async share(): Promise<void> {
    const { id, name, kind, note, shared } = this.poi();
    if (
      !shared &&
      !this.confirm.ask(
        `Condividere «${name}» con tutte le persone di Zonedose? Vedranno nome, tipo, luogo, quota e il tuo nome, non la nota. Non condividere casa tua.`,
      )
    ) {
      return;
    }
    await this.act('change', () => this.store.change(id, { name, kind, note, shared: !shared }));
  }

  protected async remove(): Promise<void> {
    const { id } = this.poi();
    this.busy.set(true);
    const question = await this.deletionQuestion();
    // Another took its place in the card meanwhile
    if (id !== this.poi().id) {
      return;
    }
    this.busy.set(false);
    if (this.confirm.ask(question) && (await this.act('delete', () => this.store.remove(id)))) {
      this.removed.emit();
    }
  }

  /** Says what goes with it: asked now, since the list does not know. */
  private async deletionQuestion(): Promise<string> {
    const { id, name } = this.poi();
    try {
      const { photos, posts } = await this.attachments.list({ on: 'poi', id });
      const lost = [
        photos.length > 0 ? `${photos.length} foto` : null,
        posts.length > 0 ? `${posts.length} post` : null,
      ].filter((part) => part !== null);
      return lost.length > 0
        ? `Eliminare il POI «${name}» con ${lost.join(' e ')}? Non si può annullare.`
        : `Eliminare il POI «${name}»? Non si può annullare.`;
    } catch {
      return `Eliminare il POI «${name}»? Se ha foto o post, si eliminano anche quelli. Non si può annullare.`;
    }
  }

  /** Whether it was done. */
  private async act(action: 'change' | 'delete', work: () => Promise<void>): Promise<boolean> {
    const { id } = this.poi();
    this.busy.set(true);
    this.error.set(null);
    let error: string | null = null;
    try {
      await work();
    } catch (e) {
      error = describePoiError(e, action);
    }
    // Of this one: another can be shown in the meantime
    if (id === this.poi().id) {
      this.busy.set(false);
      this.error.set(error);
    }
    return error === null;
  }
}
