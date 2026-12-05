import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { describeGarminError, GarminActivity, GarminService } from '../garmin/garmin.service';
import { activityTypeLabel, formatDistance, formatDuration, formatPace } from './format';

/** Activities asked for at a time. */
export const PAGE_SIZE = 30;

/** The activities synced from Garmin, newest first, a page at a time. */
@Component({
  selector: 'app-activities',
  imports: [DatePipe, RouterLink],
  templateUrl: './activities.html',
})
export class Activities {
  private readonly api = inject(GarminService);

  protected readonly activities = signal<GarminActivity[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadingMore = signal(false);
  /** A full page came back: there may be older ones. */
  protected readonly hasMore = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly typeLabel = activityTypeLabel;
  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly pace = formatPace;

  constructor() {
    void this.load();
  }

  protected async more(): Promise<void> {
    const last = this.activities().at(-1);
    if (!last) {
      return;
    }
    this.loadingMore.set(true);
    this.error.set(null);
    try {
      const page = await this.api.activities(PAGE_SIZE, last.start_time);
      this.activities.update((list) => [...list, ...page]);
      this.hasMore.set(page.length === PAGE_SIZE);
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loadingMore.set(false);
    }
  }

  private async load(): Promise<void> {
    try {
      const page = await this.api.activities(PAGE_SIZE);
      this.activities.set(page);
      this.hasMore.set(page.length === PAGE_SIZE);
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }
}
