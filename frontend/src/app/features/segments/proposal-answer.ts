import { Component, computed, inject, input, output, signal } from '@angular/core';

import { button, FIELD_LABEL, INPUT } from '../../shared/ui/ui-classes';
import { describeSegmentError, MAX_SEGMENT_NAME, suggestedName } from './segments.format';
import { Segment, SegmentsService } from './segments.service';

/** The answer to a proposal: a segment, with a name suggested from its figures, or not interested. */
@Component({
  selector: 'app-proposal-answer',
  template: `
    <form class="flex flex-wrap items-end gap-2" (submit)="confirm($event)">
      <label class="min-w-0 grow {{ ui.fieldLabel }}">
        <span>Nome del segmento</span>
        <input
          type="text"
          [class]="ui.input"
          [attr.maxlength]="maxName"
          [value]="name()"
          (input)="typed.set($any($event.target).value)"
        />
      </label>
      <button type="submit" [class]="ui.primary" [disabled]="busy() || !name().trim()">
        Crea segmento
      </button>
      <button type="button" [class]="ui.secondary" [disabled]="busy()" (click)="dismiss()">
        Non mi interessa
      </button>
      @if (error(); as message) {
        <p role="alert" class="w-full text-sm text-danger">{{ message }}</p>
      }
    </form>
  `,
})
export class ProposalAnswer {
  protected readonly ui = {
    fieldLabel: FIELD_LABEL,
    input: INPUT,
    primary: button('primary'),
    secondary: button('secondary'),
  };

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
