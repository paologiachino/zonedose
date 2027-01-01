import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { PageSection } from '../../shared/page-section';
import { NAME_LINK } from '../../shared/ui/ui-classes';
import { formatDistance, formatDuration } from '../activities/format';
import { PlaceBadge } from './place-badge';
import { describeSegmentError, formatGap, formatGrade, formatPassSpeed } from './segments.format';
import { ActivitySegment, SegmentsService } from './segments.service';

/** The segments covered in one activity: the time of each pass, its place and the gap from the best. */
@Component({
  selector: 'app-activity-segments',
  imports: [NgTemplateOutlet, PageSection, PlaceBadge, RouterLink],
  template: `
    @if (bare()) {
      <ng-container [ngTemplateOutlet]="list" />
    } @else {
      <app-page-section key="segments" heading="Segmenti" headingClass="text-[22px] font-bold"
        ><ng-template><ng-container [ngTemplateOutlet]="list" /></ng-template
      ></app-page-section>
    }
    <ng-template #list>
      @if (error(); as message) {
        <p role="alert" class="text-sm text-danger">{{ message }}</p>
      } @else if (passes(); as list) {
        @if (list.length === 0) {
          <p class="text-sm text-muted">
            Nessun segmento in questa attività.
            @if (!bare()) {
              Per crearne uno, premi «Crea segmento» sotto la mappa.
            }
          </p>
        } @else {
          <ul
            class="flex flex-col divide-y divide-hairline"
            [class]="bare() ? '' : 'rounded-2xl border border-hairline bg-white shadow-raised'"
          >
            @for (p of list; track p.segment_id + '-' + p.number) {
              <li class="flex items-center gap-3 py-3 text-sm" [class.px-4]="!bare()">
                @if (p.of > 1) {
                  <app-place-badge [rank]="p.rank" [of]="p.of" />
                }
                <div class="min-w-0 flex-1">
                  <a
                    [routerLink]="['/segments', p.segment_id]"
                    class="{{ nameLink }} wrap-anywhere"
                    >{{ p.name }}</a
                  >
                  @if (lapped().has(p.segment_id)) {
                    <span class="text-muted"> · giro {{ p.number }}</span>
                  }
                  <p class="text-muted">
                    {{ distance(p.length_m) }}
                    @if (p.average_grade !== null) {
                      · {{ grade(p.average_grade) }}
                    }
                    · {{ passSpeed(p.sport, p.average_speed_mps) }}
                    @if (p.of > 1) {
                      · {{ p.of }} passaggi
                    }
                  </p>
                </div>
                <div class="shrink-0 text-right tabular-nums">
                  <p class="text-base font-bold">{{ duration(p.seconds) }}</p>
                  @if (p.of === 1) {
                    <p class="text-muted">Unico passaggio</p>
                  } @else if (p.rank === 1) {
                    <p class="font-bold text-ok">Miglior tempo</p>
                  } @else {
                    <p class="text-muted">{{ gap(p.behind_s) }} dal primo</p>
                  }
                </div>
              </li>
            }
          </ul>
        }
      } @else {
        <p class="text-sm text-muted">Caricamento…</p>
      }
    </ng-template>
  `,
})
export class ActivitySegments {
  protected readonly nameLink = NAME_LINK;
  private readonly api = inject(SegmentsService);

  readonly activityId = input.required<number>();
  /** Without its section and frame, for a place that has them already. */
  readonly bare = input(false);

  /** Null until the first answer. */
  protected readonly passes = signal<ActivitySegment[] | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly grade = formatGrade;
  protected readonly gap = formatGap;
  protected readonly passSpeed = formatPassSpeed;

  /** Segments covered more than once: their rows say which lap. */
  protected readonly lapped = computed(
    () => new Set((this.passes() ?? []).filter((p) => p.number > 1).map((p) => p.segment_id)),
  );

  /** Answers to an older request are dropped. */
  private request = 0;

  constructor() {
    effect(() => void this.load(this.activityId()));
  }

  /** Reads the passes again, after a segment was created. */
  reload(): Promise<void> {
    return this.load(this.activityId());
  }

  private async load(activityId: number): Promise<void> {
    const request = ++this.request;
    try {
      const passes = await this.api.ofActivity(activityId);
      if (request === this.request) {
        this.passes.set(passes);
        this.error.set(null);
      }
    } catch (error) {
      if (request === this.request) {
        this.error.set(describeSegmentError(error, 'load'));
      }
    }
  }
}
