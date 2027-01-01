import { inject, Injectable, signal } from '@angular/core';

import { Webcam, WebcamsService } from './webcams.service';

/** The list of the webcams, one for every map: it hardly changes, so it is asked for once. */
@Injectable({ providedIn: 'root' })
export class WebcamsStore {
  private readonly api = inject(WebcamsService);

  readonly webcams = signal<readonly Webcam[]>([]);
  /** `none`: this installation has no weather service. */
  readonly state = signal<'idle' | 'loading' | 'ready' | 'none' | 'failed'>('idle');

  /** Nothing is done when they are there, or on their way. */
  async load(): Promise<void> {
    if (this.state() === 'loading' || this.state() === 'ready') {
      return;
    }
    this.state.set('loading');
    try {
      const webcams = await this.api.list();
      this.webcams.set(webcams ?? []);
      this.state.set(webcams ? 'ready' : 'none');
    } catch (error) {
      console.error('The webcams could not be loaded', error);
      this.state.set('failed');
    }
  }
}
