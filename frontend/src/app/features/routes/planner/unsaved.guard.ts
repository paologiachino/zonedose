import type { CanDeactivateFn } from '@angular/router';

/** A page with something to lose when it is left. */
export interface Leavable {
  /** Asks the person, if there is something not saved. */
  canLeave(): boolean;
}

export const unsavedGuard: CanDeactivateFn<Leavable> = (page) => page.canLeave();
