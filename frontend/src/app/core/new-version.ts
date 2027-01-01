import { inject, Injectable } from '@angular/core';
import { NavigationError, Router } from '@angular/router';

/** Leaves the app for an address, as typing it would: behind a service so tests can see it. */
@Injectable({ providedIn: 'root' })
export class PageLoader {
  open(url: string): void {
    globalThis.location.assign(url);
  }
}

/** What Chrome, Safari and Firefox say when a script of the app cannot be loaded. */
const NOT_LOADED =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

/**
 * After a release, a tab still open has the old version, and the code of the pages it has not
 * opened yet is no longer on the server: a press on their link would do nothing. The address is
 * then opened from the server, with the new version.
 *
 * Not when the tab has shown no page yet: it is just opened, and would do it for ever.
 */
export function openInNewVersion({ error, url }: NavigationError): void {
  const opened = inject(Router).lastSuccessfulNavigation() !== null;
  if (opened && error instanceof Error && NOT_LOADED.test(error.message)) {
    inject(PageLoader).open(url);
  }
}
