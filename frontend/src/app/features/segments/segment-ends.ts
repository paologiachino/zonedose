import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { TrackRange } from '../activities/elevation';
import { ElevationProfileView } from '../activities/elevation-profile';
import { hasDistance, trackLength } from '../activities/format';
import { TrackMap } from '../activities/track-map';
import { GarminService, GarminTrack } from '../garmin/garmin.service';
import { describeSegmentError, MIN_SEGMENT_M } from './segments.format';
import { SegmentDetail, SegmentPass, SegmentsService } from './segments.service';

/** How far a press on a button moves an end. */
const STEP_M = 50;
/** Road shown before and after the segment: this share of it, and at least so much. */
const AROUND = 0.25;
const MIN_AROUND_M = 2000;
/** Degrees within which two positions are the same point: a centimetre. */
const SAME_POINT = 1e-7;

type End = 'from' | 'to';

/** The distance from the start at each point, worked out from the positions when the watch did not measure it. */
function distances(track: GarminTrack): number[] {
  if (hasDistance(track)) {
    return track.distance_m.map((d) => d ?? 0);
  }
  let total = 0;
  return track.coordinates.map((c, i) =>
    i === 0 ? 0 : (total += trackLength([track.coordinates[i - 1], c])),
  );
}

function nearest(values: readonly number[], value: number): number {
  let best = 0;
  values.forEach((v, i) => {
    if (Math.abs(v - value) < Math.abs(values[best] - value)) {
      best = i;
    }
  });
  return best;
}

/** Where the segment is in a track: its own points if it was cut from it, the pass on it otherwise. */
function locate(segment: SegmentDetail, pass: SegmentPass, track: GarminTrack): TrackRange {
  const line = segment.coordinates;
  const isAt = (i: number, [lon, lat]: [number, number]) => {
    const point = track.coordinates[i];
    return (
      point !== undefined &&
      Math.abs(point[0] - lon) < SAME_POINT &&
      Math.abs(point[1] - lat) < SAME_POINT
    );
  };
  const last = line.length - 1;
  const own = track.coordinates.findIndex((_, i) => isAt(i, line[0]) && isAt(i + last, line[last]));
  if (own >= 0) {
    return { from: own, to: own + last };
  }
  const start = (Date.parse(pass.start_time) - Date.parse(track.started_at)) / 1000;
  return {
    from: nearest(track.seconds, start),
    to: nearest(track.seconds, start + pass.seconds),
  };
}

function slice(track: GarminTrack, from: number, to: number): GarminTrack {
  const cut = <T>(values: T[]) => values.slice(from, to + 1);
  return {
    ...track,
    coordinates: cut(track.coordinates),
    seconds: cut(track.seconds),
    altitude_m: cut(track.altitude_m),
    heart_rate: cut(track.heart_rate),
    distance_m: cut(track.distance_m),
    speed_mps: cut(track.speed_mps),
    power_w: cut(track.power_w),
    cadence_rpm: cut(track.cadence_rpm),
  };
}

/** What is being edited: the road around the segment, from point `offset` of the activity. */
interface Road {
  activityId: number;
  track: GarminTrack;
  along: number[];
  offset: number;
  /** The segment as it is today, as points of `track`. */
  original: TrackRange;
}

/**
 * Moves the two ends of a segment along the activity it was cut from, on the
 * map and the elevation profile: by dragging, or 50 m at a time with buttons,
 * since on a long climb a pixel is already tens of metres.
 */
@Component({
  selector: 'app-segment-ends',
  imports: [ElevationProfileView, TrackMap],
  template: `
    @if (road(); as r) {
      <app-track-map
        [coordinates]="r.track.coordinates"
        [highlight]="range()"
        [position]="hover()"
      />
      <app-elevation-profile
        [track]="r.track"
        [selected]="range()"
        (selection)="choose($event)"
        (hover)="hover.set($event)"
      />
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        @for (e of ends; track e.end) {
          <div class="flex items-center gap-2">
            <span class="text-slate-600">{{ e.label }}</span>
            <button
              type="button"
              class="rounded-md border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
              [attr.aria-label]="e.name + ' ' + step + ' m indietro'"
              [disabled]="busy()"
              (click)="move(e.end, -step)"
            >
              −{{ step }} m
            </button>
            <button
              type="button"
              class="rounded-md border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50 disabled:opacity-50"
              [attr.aria-label]="e.name + ' ' + step + ' m avanti'"
              [disabled]="busy()"
              (click)="move(e.end, step)"
            >
              +{{ step }} m
            </button>
          </div>
        }
      </div>
      <p class="text-sm text-slate-600">
        @if (tooShort()) {
          Un segmento deve essere lungo almeno {{ minLength }} m.
        } @else {
          Quando salvi, Zonedose cerca di nuovo i passaggi e i tempi cambiano con il nuovo tratto.
        }
      </p>
    } @else if (loading()) {
      <p class="text-slate-500">Caricamento…</p>
    } @else if (!error()) {
      <p class="text-slate-600">
        Serve un'attività con un passaggio su questo segmento e la sua traccia: ora non ce n'è
        nessuna.
      </p>
    }
    @if (error(); as message) {
      <p role="alert" class="text-sm text-red-700">{{ message }}</p>
    }
    <div class="flex gap-2">
      @if (road()) {
        <button
          type="button"
          class="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
          [disabled]="busy() || tooShort() || !changed()"
          (click)="save()"
        >
          {{ busy() ? 'Cerco i passaggi…' : 'Salva' }}
        </button>
      }
      <button
        type="button"
        class="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50"
        [disabled]="busy()"
        (click)="cancelled.emit()"
      >
        Annulla
      </button>
    </div>
  `,
  host: { class: 'flex flex-col gap-3' },
})
export class SegmentEnds {
  private readonly api = inject(SegmentsService);
  private readonly garmin = inject(GarminService);
  private readonly destroyRef = inject(DestroyRef);

  readonly segment = input.required<SegmentDetail>();
  readonly saved = output<SegmentDetail>();
  readonly cancelled = output<void>();

  protected readonly step = STEP_M;
  protected readonly minLength = MIN_SEGMENT_M;
  protected readonly ends: readonly { end: End; label: string; name: string }[] = [
    { end: 'from', label: 'Inizio', name: "Sposta l'inizio" },
    { end: 'to', label: 'Fine', name: 'Sposta la fine' },
  ];

  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly hover = signal<number | null>(null);
  protected readonly road = signal<Road | null>(null);
  /** The stretch chosen, as points of the road shown. */
  protected readonly range = signal<TrackRange | null>(null);

  protected readonly changed = computed(() => {
    const [range, original] = [this.range(), this.road()?.original];
    return range?.from !== original?.from || range?.to !== original?.to;
  });
  protected readonly tooShort = computed(() => {
    const [range, road] = [this.range(), this.road()];
    return !range || !road || road.along[range.to] - road.along[range.from] < MIN_SEGMENT_M;
  });

  constructor() {
    effect(() => {
      const segment = this.segment();
      untracked(() => void this.load(segment));
    });
  }

  private async load(segment: SegmentDetail): Promise<void> {
    // The activity it was cut from has a pass exactly as long; without it, the most alike
    const off = (p: SegmentPass) => Math.abs(p.distance_m - segment.length_m);
    const [pass] = [...segment.ranking].sort((a, b) => off(a) - off(b));
    try {
      const track = pass ? await this.garmin.track(pass.activity_id) : null;
      if (pass && track) {
        const along = distances(track);
        const { from, to } = locate(segment, pass, track);
        const around = Math.max(MIN_AROUND_M, AROUND * segment.length_m);
        const first = nearest(along, along[from] - around);
        const last = nearest(along, along[to] + around);
        const original = { from: from - first, to: to - first };
        this.road.set({
          activityId: pass.activity_id,
          track: slice(track, first, last),
          along: along.slice(first, last + 1),
          offset: first,
          original,
        });
        this.range.set(original);
      }
    } catch (error) {
      this.error.set(describeSegmentError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }

  /** A stretch from the profile; cleared there, the one of today comes back. */
  protected choose(range: TrackRange | null): void {
    const original = this.road()?.original;
    this.range.set(range ?? (original ? { ...original } : null));
  }

  protected move(end: End, by: number): void {
    const [range, road] = [this.range(), this.road()];
    if (!range || !road) {
      return;
    }
    const near = nearest(road.along, road.along[range[end]] + by);
    // Where the points are far apart the nearest may be the one it is on
    const beside = near === range[end] ? near + Math.sign(by) : near;
    const at = Math.min(Math.max(beside, 0), road.along.length - 1);
    const next = { ...range, [end]: at };
    if (next.from < next.to) {
      this.range.set(next);
    }
  }

  protected async save(): Promise<void> {
    const [range, road] = [this.range(), this.road()];
    if (!range || !road || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const segment = await this.api.moveEnds(this.segment().id, {
        activity_id: road.activityId,
        from: range.from + road.offset,
        to: range.to + road.offset,
      });
      // Nobody listens once the page was left
      if (!this.destroyRef.destroyed) {
        this.saved.emit(segment);
      }
    } catch (error) {
      this.error.set(describeSegmentError(error, 'move'));
    } finally {
      this.busy.set(false);
    }
  }
}
