import { Component, computed, inject, input, output, signal } from '@angular/core';

import { describeSegmentError, MAX_SEGMENT_NAME, suggestedName } from './segments.format';
import { Segment, SegmentsService } from './segments.service';

/** The answer to a proposal: a segment, with a name suggested from its figures, or not interested. */
@Component({
  selector: 'app-proposal-answer',
  template: `
    <form class="flex flex-wrap items-end gap-2" (submit)="confirm($event)">
      <label class="flex min-w-0 grow flex-col gap-1 text-sm">
        <span class="text-slate-600">Nome del segmento</span>
        <input
          type="text"
          class="rounded-md border border-slate-300 bg-white px-2 py-1.5"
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
        Crea segmento
      </button>
      <button
        type="button"
        class="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50"
        [disabled]="busy()"
        (click)="dismiss()"
      >
        Non mi interessa
      </button>
      @if (error(); as message) {
        <p role="alert" class="w-full text-sm text-red-700">{{ message }}</p>
      }
    </form>
  `,
})
export class ProposalAnswer {
  private readonly api = inject(SegmentsService);

  readonly proposal = input.required<Segment>();
  readonly confirmed = output<Segment>();
  readonly dismissed = output<void>();

  protected readonly maxName = MAX_SEGMENT_NAME;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly typed = signal<string | null>(null);

  protected readonly name = computed(() => {
    const p = this.proposal();
    return this.typed() ?? (p.name || suggestedName(p.length_m, p.average_grade, p.kind));
  });

  protected async confirm(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.name().trim();
    if (name) {
      await this.answer('confirm', async (id) => {
        const segment = await this.api.confirm(id, name);
        return () => this.confirmed.emit(segment);
      });
    }
  }

  protected async dismiss(): Promise<void> {
    await this.answer('dismiss', async (id) => {
      await this.api.dismiss(id);
      return () => this.dismissed.emit();
    });
  }

  private async answer(
    action: 'confirm' | 'dismiss',
    send: (id: number) => Promise<() => void>,
  ): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      (await send(this.proposal().id))();
    } catch (error) {
      this.error.set(describeSegmentError(error, action));
    } finally {
      this.busy.set(false);
    }
  }
}
