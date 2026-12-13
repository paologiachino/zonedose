import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { GarminStatusStore } from '../garmin/garmin-status.store';

/** Garmin connection summary at the bottom of the sidebar. Shows nothing while loading or when the status cannot be read. */
@Component({
  selector: 'app-garmin-status-box',
  imports: [RouterLink, DatePipe],
  template: `
    @switch (store.state()) {
      @case ('synced') {
        <div class="flex items-start gap-2.5 rounded-lg bg-white/5 px-3 py-2.5 text-sm">
          <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ok ring-2 ring-white/40"></span>
          <div>
            @if (lastSync(); as last) {
              <p class="font-medium text-white">Garmin sincronizzato</p>
              <p class="text-xs text-white/60">
                ultimo aggiornamento {{ last | date: (isToday() ? 'HH:mm' : 'd MMM HH:mm') }}
              </p>
            } @else {
              <p class="font-medium text-white">Garmin collegato</p>
              <p class="text-xs text-white/60">in attesa della prima sincronizzazione</p>
            }
          </div>
        </div>
      }
      @case ('error') {
        <a
          routerLink="/profile"
          class="flex items-start gap-2.5 rounded-lg bg-white/5 px-3 py-2.5 text-sm text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        >
          <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-coral"></span>
          <span class="font-medium">Sincronizzazione non riuscita</span>
        </a>
      }
      @case ('disconnected') {
        <a
          routerLink="/profile"
          class="flex items-start gap-2.5 rounded-lg bg-white/5 px-3 py-2.5 text-sm text-white/80 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        >
          <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-white/40"></span>
          <span class="font-medium">Collega Garmin</span>
        </a>
      }
    }
  `,
})
export class GarminStatusBox {
  protected readonly store = inject(GarminStatusStore);

  protected readonly lastSync = computed(() => {
    const iso = this.store.status()?.last_sync_at;
    return iso ? new Date(iso) : null;
  });

  /** Same local calendar date as now (browser time zone). */
  protected readonly isToday = computed(() => {
    const last = this.lastSync();
    return last !== null && last.toDateString() === new Date().toDateString();
  });
}
