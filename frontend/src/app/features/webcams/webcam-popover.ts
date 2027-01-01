import { Component, input, linkedSignal } from '@angular/core';

import { LINK } from '../../shared/ui/ui-classes';
import { WebcamView } from './webcam-view';
import { WebcamViewer } from './webcam-viewer';
import type { Webcam } from './webcams.service';

/** What a webcam sees, for its popover on a map, and the button that makes it large. */
@Component({
  selector: 'app-webcam-popover',
  imports: [WebcamView, WebcamViewer],
  template: `
    <p class="mb-2 pr-8 text-base leading-tight font-bold wrap-break-word">{{ webcam().name }}</p>
    <app-webcam-view [webcam]="webcam()" />
    <button type="button" class="mt-1.5 cursor-pointer" [class]="link" (click)="large.set(true)">
      Schermo intero
    </button>
    @if (large()) {
      <app-webcam-viewer [webcam]="webcam()" (closed)="large.set(false)" />
    }
  `,
})
export class WebcamPopover {
  readonly webcam = input.required<Webcam>();

  protected readonly link = LINK;
  protected readonly large = linkedSignal({ source: this.webcam, computation: () => false });
}
