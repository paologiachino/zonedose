import { computed, inject, Injectable, signal } from '@angular/core';

import { GarminKeyStatus, GarminService } from './garmin.service';

/** What the sidebar and the dashboard show about the Garmin connection. */
export type GarminState = 'loading' | 'synced' | 'error' | 'disconnected';

/**
 * The Garmin connection status, shared by the whole signed-in frame. It is
 * asked once; the pages that change it (key page) call `reload()` afterwards.
 */
@Injectable({ providedIn: 'root' })
export class GarminStatusStore {
  private readonly api = inject(GarminService);
  private pending: Promise<void> | null = null;

  readonly status = signal<GarminKeyStatus | null>(null);
  readonly loaded = signal(false);
  readonly state = computed<GarminState>(() => {
    if (!this.loaded()) {
      return 'loading';
    }
    const status = this.status();
    // No status means the request failed (the backend answers 404 without a key)
    if (!status?.connected) {
      return 'disconnected';
    }
    return status.key_rejected || status.last_sync_error ? 'error' : 'synced';
  });

  /** Asks the backend on the first call only; concurrent callers share the request. */
  load(): Promise<void> {
    this.pending ??= this.reload();
    return this.pending;
  }

  /** Asks the backend again. A failed request counts as not connected. */
  async reload(): Promise<void> {
    try {
      this.status.set(await this.api.keyStatus());
    } catch {
      this.status.set(null);
    } finally {
      this.loaded.set(true);
    }
  }
}
