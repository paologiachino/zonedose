import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import {
  describeGarminError,
  GarminActivity,
  GarminService,
  GarminTrack,
} from '../garmin/garmin.service';
import {
  activityTypeLabel,
  average,
  formatDistance,
  formatDuration,
  formatPace,
  trackLength,
} from './format';
import { TrackMap } from './track-map';

/**
 * One activity: its summary (handed over by the list when coming from it) and
 * its GPS track on a map.
 */
@Component({
  selector: 'app-activity-detail',
  imports: [DatePipe, RouterLink, TrackMap],
  templateUrl: './activity-detail.html',
})
export class ActivityDetail {
  private readonly api = inject(GarminService);

  /** `:id` in the address, bound by the router. */
  readonly id = input.required<string>();

  /** The summary from the list; absent when the page is opened directly. */
  protected readonly activity = signal<GarminActivity | null>(
    ((inject(Router).currentNavigation()?.extras.state ?? globalThis.history?.state)?.[
      'activity'
    ] as GarminActivity | undefined) ?? null,
  );
  protected readonly track = signal<GarminTrack | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly typeLabel = activityTypeLabel;

  /**
   * The figures shown above the map: Garmin's summary when the list handed it
   * over (it counts pauses as Garmin does), otherwise measured on the track.
   */
  protected readonly figures = computed(() => {
    const track = this.track();
    if (!track) {
      return null;
    }
    const summary = this.activity();
    const meters = summary?.distance_m ?? trackLength(track.coordinates);
    const seconds = summary?.duration_s ?? track.seconds.at(-1) ?? 0;
    const heartRate = summary?.average_hr ?? average(track.heart_rate);
    return {
      distance: formatDistance(meters),
      duration: formatDuration(seconds),
      pace: formatPace(seconds, meters),
      heartRate: heartRate === null ? '—' : `${Math.round(heartRate)} bpm`,
    };
  });

  constructor() {
    effect(() => void this.load(Number(this.id())));
  }

  private async load(id: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.track.set(Number.isSafeInteger(id) ? await this.api.track(id) : null);
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }
}
