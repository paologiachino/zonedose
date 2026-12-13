import { DatePipe } from '@angular/common';
import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { PageHeader } from '../../shared/page-header';
import { formatDistance, formatDuration, formatNumber } from '../activities/format';
import { ProposalAnswer } from './proposal-answer';
import {
  describeSegmentError,
  formatGrade,
  formatLength,
  SEGMENT_SPORT_BADGES,
  SEGMENT_SPORT_LABELS,
  SEGMENT_SPORTS,
} from './segments.format';
import { Segment, SegmentsService, SegmentSport } from './segments.service';

/** The stretches proposed as segments, then the user's segments, newest first, with how often and how fast each was covered. */
@Component({
  selector: 'app-segments',
  imports: [DatePipe, PageHeader, ProposalAnswer, RouterLink],
  templateUrl: './segments.html',
})
export class Segments {
  private readonly api = inject(SegmentsService);
  private readonly router = inject(Router);

  /** `?sport=` in the address, bound by the router: it survives opening a segment and coming back. */
  readonly sport = input<string>();

  private readonly segments = signal<Segment[]>([]);
  protected readonly proposals = signal<Segment[]>([]);
  /** The proposal just made a segment. */
  protected readonly created = signal<Segment | null>(null);
  private readonly proposalsTitle = viewChild<ElementRef<HTMLElement>>('proposalsTitle');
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

  /** The kind and the length: the other figures follow on their own. */
  protected stretch(s: Segment): string {
    return `${s.kind === 'flat' ? 'Tratto in piano' : 'Salita'} di ${formatLength(s.length_m)}`;
  }

  protected confirmed(segment: Segment): void {
    this.segments.update((all) => [segment, ...all]);
    this.answered(segment.id, segment);
  }

  protected answered(id: number, created: Segment | null = null): void {
    // The button that had the focus goes away with its card
    this.proposalsTitle()?.nativeElement.focus();
    this.created.set(created);
    this.proposals.update((all) => all.filter((p) => p.id !== id));
    void this.loadProposals();
  }

  /** Proposals are an extra: when they cannot be read the page goes on without. */
  private async loadProposals(): Promise<void> {
    try {
      this.proposals.set(await this.api.proposals());
    } catch {
      // Those already shown stay
    }
  }

  private async load(): Promise<void> {
    try {
      const [segments] = await Promise.all([this.api.list(), this.loadProposals()]);
      this.segments.set(segments);
    } catch (error) {
      this.error.set(describeSegmentError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }
}
