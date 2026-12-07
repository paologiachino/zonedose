import { inject, Injectable, signal } from '@angular/core';

import { AdminUsersService } from './admin-users.service';

/**
 * How many users wait for approval, shared by the signed-in frame (the badge in
 * the sidebar) and the admin users page. Whoever changes a user's status calls
 * `refresh()` afterwards.
 */
@Injectable({ providedIn: 'root' })
export class PendingUsersStore {
  private readonly api = inject(AdminUsersService);

  /** Number of pending users, or null when it is unknown (the request failed). */
  readonly count = signal<number | null>(null);

  /** Asks the backend for the pending list. It never rejects: a failure shows no count. */
  async refresh(): Promise<void> {
    try {
      this.count.set((await this.api.list('pending')).length);
    } catch {
      this.count.set(null);
    }
  }
}
