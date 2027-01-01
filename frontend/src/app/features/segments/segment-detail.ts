import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Confirm } from '../../core/confirm';
import { BoxSection } from '../../shared/map/box-section';
import { FullMap } from '../../shared/map/full-map';
import { FullMapView } from '../../shared/map/full-map-view';
import { PageHeader } from '../../shared/page-header';
import { FigureList } from '../../shared/ui/figure-list';
import {
  ALERT,
  badge,
  button,
  FIELD_LABEL,
  INPUT,
  LINK,
  NAME_LINK,
} from '../../shared/ui/ui-classes';
import { ElevationProfileView } from '../activities/elevation-profile';
import {
  activityTypeLabel,
  formatDistance,
  formatDuration,
  formatNumber,
} from '../activities/format';
import { CHART_FRAME } from '../activities/line-chart';
import { TrackMap } from '../activities/track-map';
import { LAYERS_CHOICE, LayersChoice, linePlaces, MapLayers } from '../layers/map-layers';
import type { PlaceId } from '../layers/map-signs';
import { PlacePopover } from '../layers/place-popover';
import { PoiCard } from '../poi/poi-card';
import { MapPoi, PoiStore } from '../poi/poi.store';
import { ConditionsStore } from '../routes/conditions.store';
import { GarminTrack } from '../garmin/garmin.service';
import { placeClasses } from './place-badge';
import { ProposalAnswer } from './proposal-answer';
import {
  describeSegmentError,
  formatGap,
  formatGrade,
  formatPassSpeed,
  MAX_SEGMENT_NAME,
  SEGMENT_SPORT_LABELS,
  SEGMENT_TERRAIN_LABELS,
  segmentTerrain,
  suggestedName,
} from './segments.format';
import { Segment, SegmentDetail, SegmentsService } from './segments.service';
import { SegmentEnds } from './segment-ends';
import { SegmentTimes } from './segment-times';
import { PlanSimilar } from '../routes/plan-similar';
import { TerrainIcon } from './terrain-icon';

/** One segment: where it is, how it climbs, and every pass ranked by time. */
@Component({
  selector: 'app-segment-detail',
  imports: [
    BoxSection,
    DatePipe,
    ElevationProfileView,
    FigureList,
    FullMap,
    PageHeader,
    PoiCard,
    ProposalAnswer,
    RouterLink,
    SegmentEnds,
    SegmentTimes,
    PlacePopover,
    TerrainIcon,
    TrackMap,
    PlanSimilar,
  ],
  providers: [
    ConditionsStore,
    FullMapView,
    MapLayers,
    PoiStore,
    {
      provide: LAYERS_CHOICE,
      useValue: { key: 'zonedose.layers.segment', on: ['webcams'] } satisfies LayersChoice,
    },
  ],
  templateUrl: './segment-detail.html',
})
export class SegmentDetailPage {
  private readonly api = inject(SegmentsService);
  private readonly router = inject(Router);
  private readonly confirm = inject(Confirm);
  protected readonly layers = inject(MapLayers);

  /** `:id` in the address, bound by the router. */
  readonly id = input.required<string>();

  protected readonly segment = signal<SegmentDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  /** A rename or a deletion that failed. */
  protected readonly actionError = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** The name being typed; null while the form is closed. */
  protected readonly draft = signal<string | null>(null);
  /** Whether its two ends are being moved. */
  protected readonly moving = signal(false);
  /** What changed once they were moved. */
  protected readonly notice = signal<string | null>(null);
  protected readonly hover = signal<number | null>(null);
  protected readonly pois = inject(PoiStore).visible;
  /** The point of interest whose card is open. */
  protected readonly poi = signal<MapPoi | null>(null);
  /** The weather station or the webcam whose popover is open on the map. */
  protected readonly openPlace = signal<PlaceId | null>(null);

  protected readonly maxName = MAX_SEGMENT_NAME;
  protected readonly sportLabels = SEGMENT_SPORT_LABELS;
  protected readonly terrainLabels = SEGMENT_TERRAIN_LABELS;
  protected readonly terrain = segmentTerrain;
  protected readonly place = placeClasses;
  protected readonly ui = {
    alert: ALERT,
    badge: badge(),
    chartFrame: CHART_FRAME,
    danger: button('danger'),
    fieldLabel: FIELD_LABEL,
    heading: 'text-[22px] font-bold',
    input: INPUT,
    link: LINK,
    nameLink: NAME_LINK,
    primary: button('primary'),
    secondary: button('secondary'),
  };
  protected readonly typeLabel = activityTypeLabel;
  protected readonly duration = formatDuration;
  protected readonly number = formatNumber;
  protected readonly gap = formatGap;
  protected readonly passSpeed = formatPassSpeed;

  protected readonly heading = computed(() => {
    const s = this.segment();
    if (s) {
      return s.name || suggestedName(s.length_m, s.average_grade, s.kind);
    }
    return this.loading() || this.loadError() ? 'Segmento' : 'Segmento non trovato';
  });

  protected readonly figures = computed(() => {
    const s = this.segment();
    return s
      ? [
          { label: 'Lunghezza', value: formatDistance(s.length_m) },
          { label: 'Pendenza media', value: formatGrade(s.average_grade) },
          { label: 'Dislivello positivo', value: formatNumber(s.gain_m, 'm') },
          { label: 'Dislivello negativo', value: formatNumber(s.loss_m, 'm') },
          { label: 'Tempo migliore', value: formatDuration(s.best_s) },
          { label: 'Passaggi', value: formatNumber(s.passes) },
        ].filter((f) => f.value !== '—')
      : [];
  });

  /** The segment's line as the elevation profile reads a track: only places, no times. */
  protected readonly track = computed<GarminTrack | null>(() => {
    const s = this.segment();
    if (!s) {
      return null;
    }
    const none = s.coordinates.map(() => null);
    return {
      activity_id: 0,
      started_at: s.created_at,
      coordinates: s.coordinates,
      seconds: s.coordinates.map(() => 0),
      altitude_m: s.altitude_m,
      heart_rate: none,
      distance_m: s.distance_m,
      speed_mps: none,
      power_w: none,
      cadence_rpm: none,
    };
  });

  private readonly view = inject(FullMapView);
  /** The line while its map is as large as the window. */
  protected readonly largeTrack = computed(() => (this.view.full() ? this.track() : null));
  /** On a phone, always in sight under the large map. */
  protected readonly few = computed(() => {
    const short: Record<string, string> = {
      Lunghezza: 'Lunghezza',
      'Pendenza media': 'Pendenza',
      'Tempo migliore': 'Migliore',
    };
    return this.figures()
      .filter((f) => f.label in short)
      .map((f) => ({ ...f, label: short[f.label] }));
  });
  /** One at a time under the large map. */
  protected readonly chartChoices = computed(() => {
    const s = this.segment();
    return [
      ...(s?.altitude_m.some((a) => a !== null)
        ? [{ value: 'altitude', label: 'Altimetria' }]
        : []),
      ...(s && s.ranking.length > 1 ? [{ value: 'times', label: 'Tempi per data' }] : []),
    ];
  });

  protected readonly hasPower = computed(
    () => this.segment()?.ranking.some((p) => p.average_power_w !== null) ?? false,
  );
  /** Activities with more than one pass: their rows say which lap. */
  private readonly lapped = computed(() => {
    const seen = new Set<number>();
    const lapped = new Set<number>();
    for (const p of this.segment()?.ranking ?? []) {
      (seen.has(p.activity_id) ? lapped : seen).add(p.activity_id);
    }
    return lapped;
  });

  /** Answers to an older request are dropped. */
  private request = 0;

  constructor() {
    effect(() => void this.load(Number(this.id())));
    effect(() => {
      const s = this.segment();
      this.layers.sport.set(s?.sport ?? null);
      this.layers.except.set(s?.id ?? null);
    });
    this.layers.follow(() => {
      const s = this.segment();
      return s && linePlaces(s);
    });
  }

  protected hasLaps(activityId: number): boolean {
    return this.lapped().has(activityId);
  }

  protected confirmed(segment: Segment): void {
    this.segment.update((s) =>
      s?.id === segment.id ? { ...s, name: segment.name, status: segment.status } : s,
    );
  }

  protected async dismissed(): Promise<void> {
    await this.router.navigate(['/segments']);
  }

  protected startMoving(): void {
    this.actionError.set(null);
    this.notice.set(null);
    this.hover.set(null);
    this.moving.set(true);
  }

  protected moved(segment: SegmentDetail): void {
    const before = this.segment()?.passes ?? 0;
    const now = segment.passes === 1 ? '1 passaggio' : `${segment.passes} passaggi`;
    this.notice.set(`Segmento aggiornato: ora ha ${now}, prima ${before}.`);
    this.segment.set(segment);
    this.moving.set(false);
  }

  protected startRenaming(name: string): void {
    this.actionError.set(null);
    this.draft.set(name);
  }

  protected async rename(event: Event): Promise<void> {
    event.preventDefault();
    const segment = this.segment();
    const name = this.draft()?.trim();
    if (!segment || !name || this.busy()) {
      return;
    }
    await this.act('rename', async (isLatest) => {
      const renamed = await this.api.rename(segment.id, name);
      if (isLatest()) {
        this.segment.set({ ...segment, name: renamed.name });
        this.draft.set(null);
      }
    });
  }

  protected async remove(): Promise<void> {
    const segment = this.segment();
    if (
      !segment ||
      this.busy() ||
      !this.confirm.ask(
        `Eliminare il segmento «${segment.name}» e i suoi passaggi? Le attività non vengono toccate.${
          segment.kind === 'custom' ? '' : ' Zonedose non lo proporrà più.'
        }`,
      )
    ) {
      return;
    }
    await this.act('delete', async (isLatest) => {
      await this.api.delete(segment.id);
      if (isLatest()) {
        await this.router.navigate(['/segments']);
      }
    });
  }

  private async act(
    action: 'rename' | 'delete',
    work: (isLatest: () => boolean) => Promise<void>,
  ): Promise<void> {
    const id = this.request;
    const isLatest = () => id === this.request;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await work(isLatest);
    } catch (error) {
      if (isLatest()) {
        this.actionError.set(describeSegmentError(error, action));
      }
    } finally {
      if (isLatest()) {
        this.busy.set(false);
      }
    }
  }

  private async load(id: number): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.loadError.set(null);
    this.actionError.set(null);
    this.busy.set(false);
    this.draft.set(null);
    this.moving.set(false);
    this.notice.set(null);
    this.hover.set(null);
    this.poi.set(null);
    this.openPlace.set(null);
    this.segment.set(null);
    try {
      const segment = Number.isSafeInteger(id) ? await this.api.get(id) : null;
      if (request === this.request) {
        this.segment.set(segment);
      }
    } catch (error) {
      if (request === this.request) {
        this.loadError.set(describeSegmentError(error, 'load'));
      }
    } finally {
      if (request === this.request) {
        this.loading.set(false);
      }
    }
  }
}
