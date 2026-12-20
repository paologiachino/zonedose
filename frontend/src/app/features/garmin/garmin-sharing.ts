import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';

import { Confirm } from '../../core/confirm';
import { Card } from '../../shared/ui/card';
import { ALERT, button, NOTICE } from '../../shared/ui/ui-classes';
import { GarminService, GarminSharing as SharingChoice, Visibility } from './garmin.service';

/**
 * The consent to share activities with the other approved accounts (decision
 * 0004). The explanation is version 1 of what people consent to: changing what
 * it says others see means a new consent version on the server.
 */
@Component({
  selector: 'app-garmin-sharing',
  imports: [Card, DatePipe],
  templateUrl: './garmin-sharing.html',
})
export class GarminSharing {
  private readonly api = inject(GarminService);
  private readonly confirm = inject(Confirm);

  protected readonly ui = {
    alert: ALERT,
    notice: NOTICE,
    primary: button('primary'),
    // A long label: it may wrap on a phone instead of widening the page
    secondaryLong: `${button('secondary')} whitespace-normal! text-left`,
    danger: button('danger'),
  };
  protected readonly choice = signal<SharingChoice | null>(null);
  protected readonly ticked = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  /**
   * Bumped to draw the radios again from the stored choice: after a failed save
   * the browser keeps the clicked radio, and the binding alone does not reset it.
   */
  protected readonly radios = signal(0);

  constructor() {
    void this.load();
  }

  protected async giveConsent(): Promise<void> {
    if (!this.ticked()) {
      this.error.set('Spunta la casella per dare il consenso.');
      return;
    }
    await this.save(true, this.choice()!.default_visibility, 'Condivisione attivata.');
  }

  protected async withdraw(): Promise<void> {
    await this.save(
      false,
      this.choice()!.default_visibility,
      'Consenso ritirato: nessuno vede più le tue attività.',
    );
  }

  /**
   * Changes the visibility of new activities, never the consent: it is read
   * again first, so a consent withdrawn meanwhile (another tab) is not given back
   * by a click on a preference.
   */
  protected async setDefault(visibility: Visibility): Promise<void> {
    await this.run(async () => {
      const current = await this.api.sharing();
      if (current.consented_at === null) {
        this.show(current);
        this.error.set(
          'Il consenso è stato ritirato nel frattempo: per condividere, dallo di nuovo qui sotto.',
        );
        return;
      }
      this.show(await this.api.saveSharing(true, visibility));
      this.notice.set('Preferenza salvata.');
    });
    // The stored choice, whatever the browser shows after a failure
    this.radios.update((n) => n + 1);
  }

  protected async publishAll(): Promise<void> {
    if (
      !this.confirm.ask(
        'Le attività già sincronizzate diventano pubbliche, tranne quelle che hai reso private a mano. Continuare?',
      )
    ) {
      return;
    }
    await this.run(async () => {
      const changed = await this.api.publishAll();
      this.notice.set(`${changed} attività rese pubbliche.`);
    });
  }

  private async load(): Promise<void> {
    try {
      this.show(await this.api.sharing());
    } catch (error) {
      this.error.set(describe(error));
    }
  }

  private async save(consent: boolean, visibility: Visibility, done: string): Promise<void> {
    await this.run(async () => {
      this.show(await this.api.saveSharing(consent, visibility));
      this.notice.set(done);
    });
  }

  private show(choice: SharingChoice): void {
    this.choice.set(choice);
    this.ticked.set(false);
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    try {
      await work();
    } catch (error) {
      this.error.set(describe(error));
    } finally {
      this.busy.set(false);
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 0) {
    return 'Il server non risponde. Riprova tra poco.';
  }
  if (error instanceof HttpErrorResponse && error.status === 409) {
    return 'Prima dai il consenso alla condivisione.';
  }
  return 'Operazione non riuscita. Riprova.';
}
