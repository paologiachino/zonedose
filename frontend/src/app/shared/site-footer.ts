import { Component } from '@angular/core';

/**
 * Navy footer bar with the AdoonDev credit. A page may project a short note
 * (the login projects the approval sentence; the account-status pages do not).
 */
@Component({
  selector: 'app-site-footer',
  host: { class: 'block' },
  template: `
    <footer
      class="flex flex-wrap items-center justify-between gap-3 bg-navy px-6 py-5 text-xs text-white/70 sm:px-8"
    >
      <span><ng-content /></span>
      <span>
        Zonedose è un progetto
        <a
          href="https://adoon.dev"
          target="_blank"
          rel="noopener"
          class="font-semibold text-white underline-offset-4 hover:underline"
          >Adoon<span class="text-coral">Dev</span></a
        >
        · © {{ year }}
      </span>
    </footer>
  `,
})
export class SiteFooter {
  protected readonly year = new Date().getFullYear();
}
