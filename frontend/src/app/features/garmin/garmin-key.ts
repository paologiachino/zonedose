import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Confirm } from '../../core/confirm';
import { Card } from '../../shared/ui/card';
import { ALERT, button, INPUT, LINK, NOTICE, WARNING } from '../../shared/ui/ui-classes';
import { GarminSharing } from './garmin-sharing';
import { GarminStatusStore } from './garmin-status.store';
import { describeGarminError, GarminKeyStatus, GarminService } from './garmin.service';

/** Where each person creates their Garmin Connect Personal API key. */
export const GARMIN_KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken';

/**
 * The connection to Garmin, a section of the profile page: save (or replace) the personal API key, see how the
 * last sync went, sync now, disconnect. The key is sent once and never shown again.
 */
@Component({
  selector: 'app-garmin-key',
  imports: [Card, DatePipe, FormsModule, GarminSharing, RouterLink],
  templateUrl: './garmin-key.html',
})
export class GarminKey {
  private readonly api = inject(GarminService);
  private readonly confirm = inject(Confirm);
  private readonly store = inject(GarminStatusStore);

  protected readonly keyPage = GARMIN_KEY_PAGE;
  protected readonly ui = {
    alert: ALERT,
    notice: NOTICE,
    warning: WARNING,
    input: INPUT,
    link: LINK,
    primary: button('primary'),
    secondary: button('secondary'),
    danger: button('danger'),
  };
  protected readonly status = signal<GarminKeyStatus | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  /** The form is open: always when not connected, on request to replace the key. */
  protected readonly replacing = signal(false);
  protected apiKey = '';

  constructor() {
    void this.load();
  }

  protected showForm(): boolean {
    const status = this.status();
    return status !== null && (!status.connected || this.replacing());
  }

  protected async save(): Promise<void> {
    const key = this.apiKey.trim();
    if (!key) {
      this.error.set('Incolla la chiave creata su Garmin Connect.');
      return;
    }
    await this.run('save', async () => {
      this.status.set(await this.api.saveKey(key));
      await this.store.reload();
      // The key leaves the page as soon as it is saved
      this.apiKey = '';
      this.replacing.set(false);
      this.notice.set(
        'Chiave verificata con Garmin e salvata. Ora puoi sincronizzare le attività.',
      );
    });
  }

  protected async sync(): Promise<void> {
    await this.run('sync', async () => {
      const result = await this.api.sync();
      const parts = [
        `${result.added} ${result.added === 1 ? 'nuova attività' : 'nuove attività'}`,
        ...(result.updated > 0
          ? [`${result.updated} ${result.updated === 1 ? 'aggiornata' : 'aggiornate'} da Garmin`]
          : []),
        ...(result.removed > 0
          ? [`${result.removed} ${result.removed === 1 ? 'cancellata' : 'cancellate'} su Garmin`]
          : []),
        `${result.tracks_added} ${result.tracks_added === 1 ? 'traccia GPS' : 'tracce GPS'}`,
      ];
      this.notice.set(`Sincronizzazione completata: ${parts.join(', ')}.`);
    });
    // The outcome (also of a failure) is recorded next to the key
    await this.refresh();
  }

  protected async disconnect(): Promise<void> {
    if (
      !this.confirm.ask(
        'Scollegare Garmin? La chiave viene cancellata; le attività già sincronizzate restano.',
      )
    ) {
      return;
    }
    await this.run('delete', async () => {
      await this.api.deleteKey();
      this.notice.set('Garmin scollegato. Puoi anche revocare la chiave su Garmin Connect.');
      await this.refresh();
    });
  }

  protected cancelReplace(): void {
    this.apiKey = '';
    this.replacing.set(false);
    this.error.set(null);
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.status.set(await this.api.keyStatus());
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Reloads the shared status, so the dashboard follows, and shows it here too. */
  private async refresh(): Promise<void> {
    await this.store.reload();
    // On a failed request the message of the action that just ran is the one to show
    const status = this.store.status();
    if (status) {
      this.status.set(status);
    }
  }

  private async run(action: 'save' | 'sync' | 'delete', work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    try {
      await work();
    } catch (error) {
      this.error.set(describeGarminError(error, action));
    } finally {
      this.busy.set(false);
    }
  }
}
