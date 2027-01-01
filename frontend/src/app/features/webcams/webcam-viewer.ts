import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';

import { button } from '../../shared/ui/ui-classes';
import { WebcamView } from './webcam-view';
import type { Webcam } from './webcams.service';

/**
 * A webcam as large as the window. The browser's own dialog, as for the photos: it keeps the focus
 * inside, closes with Esc and gives the focus back.
 */
@Component({
  selector: 'app-webcam-viewer',
  imports: [WebcamView],
  // Esc closes this only, not what it was opened from
  host: { '(keydown.escape)': '$event.stopPropagation()' },
  template: `
    <dialog
      #dialog
      [attr.aria-label]="'Webcam ' + webcam().name"
      class="m-0 h-dvh max-h-none w-screen max-w-none bg-navy text-white backdrop:bg-navy"
      (close)="closed.emit()"
    >
      <div class="flex h-full flex-col">
        <div class="flex items-center justify-between gap-3 px-3.5 py-2">
          <p class="min-w-0 text-sm font-bold wrap-break-word">{{ webcam().name }}</p>
          <button type="button" [class]="ui.button" (click)="dialog.close()">Chiudi</button>
        </div>
        <app-webcam-view class="min-h-0 flex-1" [webcam]="webcam()" [large]="true" />
      </div>
    </dialog>
  `,
})
export class WebcamViewer {
  readonly webcam = input.required<Webcam>();
  readonly closed = output<void>();

  protected readonly ui = { button: button('on-navy') };
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }
}
