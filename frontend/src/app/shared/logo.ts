import { Component } from '@angular/core';

/**
 * Zonedose logo: the coral profile mark and the wordmark.
 * The mark is always coral; the wordmark (Sora, the only use of that font) takes the parent's text colour
 * (white on navy, navy on pearl).
 */
@Component({
  selector: 'app-logo',
  host: { class: 'inline-flex items-center gap-2' },
  template: `
    <svg viewBox="0 0 32 32" class="h-7 w-7 text-coral" aria-hidden="true">
      <path
        d="M4 22 L12 10 L18 18 L22 12 L28 22"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <span class="font-logo text-lg font-semibold tracking-tight">Zonedose</span>
  `,
})
export class Logo {}
