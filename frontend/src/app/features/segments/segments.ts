import { DatePipe } from '@angular/common';
import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { Params, Router, RouterLink } from '@angular/router';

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
  SEGMENT_TERRAIN_LABELS,
  SEGMENT_TERRAINS,
  SegmentSort,
  segmentTerrain,
  SegmentTerrain,
  sortSegments,
} from './segments.format';
import { ListedSegment, Segment, SegmentsService, SegmentSport } from './segments.service';
import { MapSegment, SegmentsMap } from './segments-map';

const SORTS: readonly SegmentSort[] = ['passes', 'passes-asc', 'length', 'length-asc'];

/**
 * The user's segments on a map and in a list, with how often and how fast
 * each was covered. The filters choose for both; the stretches proposed as
 * segments stay out until asked for.
 */
@Component({
  selector: 'app-segments',
  imports: [DatePipe, PageHeader, ProposalAnswer, RouterLink, SegmentsMap],
  templateUrl: './segments.html',
})
export class Segments {
  private readonly api = inject(SegmentsService);
  private readonly router = inject(Router);

  // In the address, bound by the router: they survive opening a segment and coming back
  readonly sport = input<string>();
  readonly type = input<string>();
  readonly sort = input<string>();
  /** `?proposals=1` shows them. */
  readonly proposals = input<string>();

  private readonly segments = signal<ListedSegment[]>([]);
  protected readonly proposed = signal<ListedSegment[]>([]);
  /** The proposal just made a segment. */
  protected readonly created = signal<Segment | null>(null);
  private readonly proposalsTitle = viewChild<ElementRef<HTMLElement>>('proposalsTitle');
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly sportLabels = SEGMENT_SPORT_LABELS;
  protected readonly sportBadges = SEGMENT_SPORT_BADGES;
  protected readonly terrainLabels = SEGMENT_TERRAIN_LABELS;
  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly number = formatNumber;
  protected readonly grade = formatGrade;

  protected readonly total = computed(() => this.segments().length);
  protected readonly proposalsShown = computed(() => this.proposals() === '1');
  /** Everything the filters choose from: the proposals only once asked for. */
  private readonly all = computed(() =>
    this.proposalsShown() ? [...this.segments(), ...this.proposed()] : this.segments(),
  );

  /** The sports that have segments, with how many. */
  protected readonly sports = computed(() =>
    SEGMENT_SPORTS.map((sport) => ({
      sport,
      count: this.all().filter((s) => s.sport === sport).length,
    })).filter((s) => s.count > 0),
  );
  /** The sport chosen; null for all, also when the address names one without segments. */
  protected readonly chosen = computed(
    () => this.sports().find((s) => s.sport === this.sport())?.sport ?? null,
  );
  protected readonly allCount = computed(() => this.all().length);

  private readonly ofSport = computed(() => {
    const sport = this.chosen();
    return this.all().filter((s) => sport === null || s.sport === sport);
  });
  /** The types present in the chosen sport, with how many. */
  protected readonly terrains = computed(() =>
    SEGMENT_TERRAINS.map((terrain) => ({
      terrain,
      count: this.ofSport().filter((s) => segmentTerrain(s) === terrain).length,
    })).filter((t) => t.count > 0),
  );
  protected readonly chosenTerrain = computed(
    () => this.terrains().find((t) => t.terrain === this.type())?.terrain ?? null,
  );
  protected readonly ofSportCount = computed(() => this.ofSport().length);

  protected readonly chosenSort = computed(() => {
    const sort = this.sort();
    return SORTS.find((s) => s === sort) ?? null;
  });

  protected readonly orders = [
    { key: 'passes', label: 'Passaggi' },
    { key: 'length', label: 'Distanza' },
  ] as const;
  protected readonly ascending = computed(() => this.chosenSort()?.endsWith('-asc') ?? false);
  /** What the list is sorted by, whichever way; null for the newest first. */
  protected readonly order = computed(() => this.chosenSort()?.replace('-asc', '') ?? null);

  private readonly filtered = computed(() => {
    const terrain = this.chosenTerrain();
    return sortSegments(
      this.ofSport().filter((s) => terrain === null || segmentTerrain(s) === terrain),
      this.chosenSort(),
    );
  });
  protected readonly shown = computed(() => this.filtered().filter((s) => s.status !== 'proposed'));
  protected readonly shownProposals = computed(() =>
    this.filtered().filter((s) => s.status === 'proposed'),
  );

  /** In an order of its own: sorting the list does not redraw the map. */
  protected readonly onMap = computed<readonly MapSegment[]>(
    () => {
      const ids = new Set(this.filtered().map((s) => s.id));
      return this.all()
        .filter((s) => ids.has(s.id) && s.coordinates.length > 1)
        .map((s) => ({
          id: s.id,
          sport: s.sport,
          proposed: s.status === 'proposed',
          name: s.name || this.stretch(s),
          detail: this.detail(s),
          coordinates: s.coordinates,
        }));
    },
    {
      equal: (a, b) =>
        a.length === b.length &&
        a.every((s, i) => s.id === b[i].id && s.proposed === b[i].proposed && s.name === b[i].name),
    },
  );

  constructor() {
    void this.load();
  }

  protected choose(sport: SegmentSport | null): void {
    this.go({ sport });
  }

  protected chooseTerrain(type: SegmentTerrain | null): void {
    this.go({ type });
  }

  protected toggleProposals(): void {
    this.go({ proposals: this.proposalsShown() ? null : 1 });
  }

  /** The greatest first; the least first at the second press. */
  protected sortBy(key: 'passes' | 'length'): void {
    this.go({ sort: this.chosenSort() === key ? `${key}-asc` : key });
  }

  protected newestFirst(): void {
    this.go({ sort: null });
  }

  private go(queryParams: Params): void {
    void this.router.navigate(['/segments'], {
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected terrain(s: Segment): string | null {
    const terrain = segmentTerrain(s);
    return terrain && SEGMENT_TERRAIN_LABELS[terrain];
  }

  private detail(s: Segment): string {
    return [
      this.terrain(s),
      formatLength(s.length_m),
      s.average_grade === null ? null : formatGrade(s.average_grade),
      `${s.passes} ${s.passes === 1 ? 'passaggio' : 'passaggi'}`,
    ]
      .filter((part) => part !== null)
      .join(' · ');
  }

  /** The kind and the length: the other figures follow on their own. */
  protected stretch(s: Segment): string {
    return `${s.kind === 'flat' ? 'Tratto in piano' : 'Salita'} di ${formatLength(s.length_m)}`;
  }

  protected confirmed(proposal: ListedSegment, segment: Segment): void {
    this.segments.update((all) => [{ ...segment, coordinates: proposal.coordinates }, ...all]);
    this.answered(segment.id, segment);
  }

  protected answered(id: number, created: Segment | null = null): void {
    // The button that had the focus goes away with its card
    this.proposalsTitle()?.nativeElement.focus();
    this.created.set(created);
    this.proposed.update((all) => all.filter((p) => p.id !== id));
    void this.loadProposals();
  }

  /** Proposals are an extra: when they cannot be read the page goes on without. */
  private async loadProposals(): Promise<void> {
    try {
      this.proposed.set(await this.api.proposals());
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
