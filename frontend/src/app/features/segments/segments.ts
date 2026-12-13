import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { PageHeader } from '../../shared/page-header';
import { formatDistance, formatDuration, formatNumber } from '../activities/format';
import {
  describeSegmentError,
  formatGrade,
  SEGMENT_SPORT_BADGES,
  SEGMENT_SPORT_LABELS,
  SEGMENT_SPORTS,
} from './segments.format';
import { Segment, SegmentsService, SegmentSport } from './segments.service';

/** The user's segments, newest first, with how often and how fast each was covered. */
@Component({
  selector: 'app-segments',
  imports: [DatePipe, PageHeader, RouterLink],
  templateUrl: './segments.html',
})
export class Segments {
  private readonly api = inject(SegmentsService);
  private readonly router = inject(Router);

  /** `?sport=` in the address, bound by the router: it survives opening a segment and coming back. */
  readonly sport = input<string>();

  private readonly segments = signal<Segment[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly sportLabels = SEGMENT_SPORT_LABELS;
  protected readonly sportBadges = SEGMENT_SPORT_BADGES;
  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly number = formatNumber;
  protected readonly grade = formatGrade;

  protected readonly total = computed(() => this.segments().length);
  /** The sports that have segments, with how many. */
  protected readonly sports = computed(() =>
    SEGMENT_SPORTS.map((sport) => ({
      sport,
      count: this.segments().filter((s) => s.sport === sport).length,
    })).filter((s) => s.count > 0),
  );
  /** The sport chosen; null for all, also when the address names one without segments. */
  protected readonly chosen = computed(
    () => this.sports().find((s) => s.sport === this.sport())?.sport ?? null,
  );
  protected readonly shown = computed(() => {
    const sport = this.chosen();
    return this.segments().filter((s) => sport === null || s.sport === sport);
  });

  constructor() {
    void this.load();
  }

  protected choose(sport: SegmentSport | null): void {
    void this.router.navigate(['/segments'], { queryParams: { sport }, replaceUrl: true });
  }

  private async load(): Promise<void> {
    try {
      this.segments.set(await this.api.list());
    } catch (error) {
      this.error.set(describeSegmentError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }
}
