import { computed, inject, Injectable, signal } from '@angular/core';

import { GarminKeyStatus, GarminService } from './garmin.service';

/** What the sidebar and the dashboard show about the Garmin connection. */
export type GarminState = 'loading' | 'synced' | 'error' | 'disconnected' | 'unavailable';

/**
 * The Garmin connection status, shared by the whole signed-in frame. It is
 * asked once; the pages that change it (key page) call `reload()` afterwards.
 */
@Injectable({ providedIn: 'root' })
export class GarminStatusStore {
  private readonly api = inject(GarminService);
  private pending: Promise<void> | null = null;
  /** Each request gets a number: only the answer to the latest one is kept. */
  private requests = 0;

  readonly status = signal<GarminKeyStatus | null>(null);
  readonly loaded = signal(false);
  readonly state = computed<GarminState>(() => {
    if (!this.loaded()) {
      return 'loading';
    }
    const status = this.status();
    // No status means the request failed (network, 5xx): the backend answers
    // 200 with connected: false when there is no key, so this is not "disconnected"
    if (!status) {
      return 'unavailable';
    }
    if (!status.connected) {
      return 'disconnected';
    }
    return status.key_rejected || status.last_sync_error ? 'error' : 'synced';
  });

  /** Asks the backend on the first call only; concurrent callers share the request. */
  load(): Promise<void> {
    this.pending ??= this.reload();
    return this.pending;
  }

  /** Asks the backend again. A failed request leaves the state 'unavailable'. */
  async reload(): Promise<void> {
    const request = ++this.requests;
    let answer: GarminKeyStatus | null;
    try {
      answer = await this.api.keyStatus();
    } catch {
      answer = null;
    }
    if (request === this.requests) {
      this.status.set(answer);
      this.loaded.set(true);
    }
  }
}
