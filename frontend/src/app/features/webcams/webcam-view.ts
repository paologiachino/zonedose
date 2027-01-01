import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

import type { Webcam } from './webcams.service';

/** The only sites whose pages are shown inside these; each webcam of Panomax has one of its own. */
const FRAMES = /^https:\/\/(live\.panoramica\.it|[a-z0-9-]+\.panomax\.com)\//;
/** How often the address of a photo changes: its source lets the browser keep it for a week. */
const FRESH_MS = 10 * 60_000;

/**
 * What a webcam sees, loaded from its source, which is always named under it. The source is not
 * told which page it is seen from.
 */
@Component({
  selector: 'app-webcam-view',
  host: { class: 'block' },
  template: `
    <figure [class]="large() ? 'flex h-full flex-col' : ''">
      @if (photo(); as address) {
        <!-- Its room is kept while it loads: the popover of the map is placed by it -->
        <img
          [src]="address"
          [alt]="'Webcam ' + webcam().name"
          referrerpolicy="no-referrer"
          [class]="
            large()
              ? 'min-h-0 w-full flex-1 object-contain'
              : 'aspect-4/3 w-full rounded-lg bg-pearl object-cover'
          "
          (error)="failed.set(true)"
        />
      } @else if (frame(); as address) {
        <!-- It cannot open itself in place of this page -->
        <iframe
          [src]="address"
          [title]="'Webcam ' + webcam().name"
          sandbox="allow-scripts allow-same-origin allow-popups"
          referrerpolicy="no-referrer"
          class="w-full"
          [class]="large() ? 'min-h-0 flex-1' : 'h-45 rounded-lg bg-pearl'"
        ></iframe>
      } @else {
        <p
          role="status"
          class="text-center text-sm"
          [class]="
            large()
              ? 'flex flex-1 items-center justify-center p-6'
              : 'rounded-lg bg-pearl px-3 py-6 text-muted'
          "
        >
          L’immagine non si carica: prova sul sito della fonte.
        </p>
      }
      <figcaption class="text-xs" [class]="large() ? 'px-3.5 py-3' : 'mt-1 text-muted'">
        Non è in diretta. Fonte:
        <a
          [href]="webcam().page_url"
          target="_blank"
          rel="noopener noreferrer"
          class="font-bold underline"
          [class.text-coral-deep]="!large()"
          >{{ webcam().source }}</a
        >
      </figcaption>
    </figure>
  `,
})
export class WebcamView {
  readonly webcam = input.required<Webcam>();
  /** As large as what it is in, on navy. */
  readonly large = input(false);

  private readonly sanitizer = inject(DomSanitizer);
  protected readonly failed = linkedSignal({ source: this.webcam, computation: () => false });
  protected readonly photo = computed(() => {
    const { image_url } = this.webcam();
    return image_url && !this.failed() ? `${image_url}?${Math.floor(Date.now() / FRESH_MS)}` : null;
  });
  protected readonly frame = computed(() => {
    const { embed_url } = this.webcam();
    return embed_url && FRAMES.test(embed_url)
      ? this.sanitizer.bypassSecurityTrustResourceUrl(embed_url)
      : null;
  });
}
