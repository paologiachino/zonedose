import { Component, DestroyRef, inject, output, signal } from '@angular/core';

import { MAP_BUTTON, MAP_NOTICE, OpenMapPanel } from '../../../shared/map/open-map-panel';
import type { Place } from './drawing';

const ASK: PositionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 };
/** How long a message stays over the map. */
const MESSAGE_MS = 8_000;
/** GeolocationPositionError.PERMISSION_DENIED */
const DENIED = 1;

/**
 * The button that asks the browser where the person is, one of those of MapButtons. It is read once
 * at each press, and stays in the page: no request has it.
 */
@Component({
  selector: 'app-locate-button',
  host: { class: 'block empty:hidden' },
  template: `
    @if (geolocation) {
      <button
        type="button"
        aria-label="La mia posizione"
        title="La mia posizione"
        class="bg-white text-navy hover:bg-pearl"
        [class]="ui.button"
        [attr.aria-busy]="looking()"
        (click)="locate(geolocation)"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          class="h-5 w-5"
          [class.motion-safe:animate-pulse]="looking()"
          fill="none"
        >
          <circle cx="10" cy="10" r="5.500" stroke="currentColor" stroke-width="1.8" />
          <circle cx="10" cy="10" r="2" fill="currentColor" />
          <path
            d="M10 1.500v3M10 15.500v3M1.500 10h3M15.500 10h3"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <p role="status" [class]="ui.notice">
        @if (message() && panel.open() === null) {
          {{ message() }}
        }
      </p>
    }
  `,
})
export class LocateButton {
  readonly found = output<Place>();

  /** Not there in every browser, whatever its type says. */
  protected readonly geolocation = navigator.geolocation as Geolocation | undefined;
  protected readonly looking = signal(false);
  protected readonly message = signal('');
  protected readonly panel = inject(OpenMapPanel);
  protected readonly ui = { button: MAP_BUTTON, notice: MAP_NOTICE };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private left = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      clearTimeout(this.timer);
    });
  }

  protected locate(geolocation: Geolocation): void {
    if (this.looking()) {
      return;
    }
    this.looking.set(true);
    this.say('');
    geolocation.getCurrentPosition(
      ({ coords }) => {
        // The answer can come to a page that was left
        if (!this.left) {
          this.looking.set(false);
          this.found.emit([coords.longitude, coords.latitude]);
        }
      },
      ({ code }) => {
        if (!this.left) {
          this.looking.set(false);
          this.say(
            code === DENIED
              ? 'Il browser non permette di leggere la posizione.'
              : 'Posizione non trovata. Riprova.',
          );
        }
      },
      ASK,
    );
  }

  private say(message: string): void {
    clearTimeout(this.timer);
    this.message.set(message);
    if (message) {
      this.timer = setTimeout(() => this.message.set(''), MESSAGE_MS);
    }
  }
}
