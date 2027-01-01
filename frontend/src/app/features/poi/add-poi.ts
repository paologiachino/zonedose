import { computed, inject, Injectable, signal } from '@angular/core';

import { Terrain } from '../../shared/map/terrain';
import type { NewPlace } from './poi-form';

type Place = NewPlace['at'];

/**
 * Adding a point of interest from the map of a track, for a page that provides it. A touch there
 * reads the charts already, so the place is asked for in another way: with the right button or a
 * long press, or with the button of the map and then a touch.
 */
@Injectable()
export class AddPoi {
  private readonly terrain = inject(Terrain);

  private readonly step = signal<
    | { show: 'choose' }
    | ({ show: 'place' | 'form' } & NewPlace)
    | { show: 'said'; text: string }
    | null
  >(null);

  readonly active = computed(() => this.step() !== null);
  /** The next touch on the map is the place. */
  readonly choosing = computed(() => this.step()?.show === 'choose');
  /** In the middle of it, not only saying how it went. */
  readonly busy = computed(() => this.active() && this.said() === null);
  /** The place, to be confirmed: a long press can be a mistake. */
  readonly asking = computed(() => this.step()?.show === 'place');
  readonly form = computed(() => {
    const step = this.step();
    return step?.show === 'form' ? step : null;
  });
  readonly said = computed(() => {
    const step = this.step();
    return step?.show === 'said' ? step.text : null;
  });
  readonly mark = computed<Place | null>(() => {
    const step = this.step();
    return step?.show === 'place' || step?.show === 'form' ? step.at : null;
  });

  /** The button of the map: asks for a place, or stops asking. */
  toggle(): void {
    this.step.set(this.step() === null || this.said() !== null ? { show: 'choose' } : null);
  }

  /** A place of the map. What is written in an open form is not lost for another one. */
  touch(at: Place): void {
    if (this.choosing()) {
      void this.write(at);
    } else if (!this.form()) {
      this.step.set({ show: 'place', at, altitude: null });
    }
  }

  /** Opens the form for the place; the altitude comes meanwhile, if it can be had. */
  async write(at: Place | null = this.mark()): Promise<void> {
    if (!at) {
      return;
    }
    this.step.set({ show: 'form', at, altitude: null });
    const [altitude] = await this.terrain.elevations([at]);
    if (this.form()?.at === at && altitude !== null) {
      this.step.set({ show: 'form', at, altitude: Math.round(altitude) });
    }
  }

  say(text: string): void {
    this.step.set({ show: 'said', text });
  }

  close(): void {
    this.step.set(null);
  }
}
