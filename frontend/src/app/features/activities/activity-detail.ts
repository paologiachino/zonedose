import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { BoxSection } from '../../shared/map/box-section';
import { FullMap } from '../../shared/map/full-map';
import { FullMapView } from '../../shared/map/full-map-view';
import { PageSection } from '../../shared/page-section';
import { SectionMenu } from '../../shared/section-menu';
import { FigureList } from '../../shared/ui/figure-list';
import { FigureTile } from '../../shared/ui/figure-tile';
import { PageBand } from '../../shared/ui/page-band';
import { ALERT, badge } from '../../shared/ui/ui-classes';
import {
  describeGarminError,
  GarminActivityDetail,
  GarminService,
  GarminLaps,
  GarminMeasures,
  GarminTrack,
} from '../garmin/garmin.service';
import {
  activityTypeLabel,
  formatDistance,
  formatDuration,
  formatNumber,
  formatPace,
  formatPaceFromSpeed,
  formatSpeed,
  HR_ZONE_COLOURS,
  POWER_ZONE_COLOURS,
  Series,
  SPORT_LABELS,
  trackCharts,
  trainingEffectLabel,
  usesPace,
  Zone,
  zones,
} from './format';
import { AttachmentsStore } from '../attachments/attachments.store';
import { PhotosAndPosts } from '../attachments/photos-and-posts';
import { ActivitySegments } from '../segments/activity-segments';
import { SegmentForm } from '../segments/segment-form';
import { SegmentPicker } from '../segments/segment-picker';
import { segmentSport } from '../segments/segments.format';
import { LAYERS_CHOICE, LayersChoice, MapLayers } from '../layers/map-layers';
import type { PlaceId } from '../layers/map-signs';
import { PlacePopover } from '../layers/place-popover';
import { AddPoi } from '../poi/add-poi';
import { AddPoiPanel } from '../poi/add-poi-panel';
import { metAlong } from '../poi/met';
import { MetList } from '../poi/met-list';
import { PoiCard } from '../poi/poi-card';
import { savedText } from '../poi/poi.format';
import { fromMine, MapPoi, POI_CHOICE, PoiStore } from '../poi/poi.store';
import { ComparePicker } from './compare-picker';
import { PowerCurve, powerZoneStarts } from './power-curve';
import { ElevationProfileView } from './elevation-profile';
import { LapTable } from './lap-table';
import { lapMarks, warmupEnd } from './laps';
import { LineChart } from './line-chart';
import { TrackCharts } from './track-charts';
import { TrackMap } from './track-map';
import { TrainingEffectPanel } from './training-effect-card';
import { VisibilitySwitch } from './visibility-switch';
import { WarmupSwitch } from './warmup-switch';
import { measuredFrom, withoutWarmup } from './without-warmup';
import { ZoneBars } from './zone-bars';
import { ZoneFigure, zoneFigures, zoneStarts } from './zone-figures';
import { bandFigures, bandProfilePath, Figure, splitUnit } from './detail-figures';
import { PlanSimilar } from '../routes/plan-similar';

/** The names of the measures on the chips of the large map, where the whole ones are long. */
const SHORT: Partial<Record<Series['key'], string>> = { heart_rate: 'FC' };

/** Said of a figure of Garmin's, beside those of a part of the activity. */
const WHOLE = ' (attività intera)';

/** Only the figures the watch recorded: a dash in every box says nothing. */
function present(figures: Figure[]): Figure[] {
  return figures.filter((f) => f.value !== '—');
}

/**
 * One activity: Garmin's figures (zones, power, Training Effect, load,
 * running dynamics), the GPS track on a map, and the measures along it.
 */
@Component({
  selector: 'app-activity-detail',
  imports: [
    ActivitySegments,
    AddPoiPanel,
    BoxSection,
    ComparePicker,
    DatePipe,
    ElevationProfileView,
    FigureList,
    FigureTile,
    FullMap,
    LapTable,
    LineChart,
    MetList,
    PageBand,
    PageSection,
    PhotosAndPosts,
    PoiCard,
    PowerCurve,
    SectionMenu,
    SegmentForm,
    TrackCharts,
    PlacePopover,
    TrackMap,
    TrainingEffectPanel,
    VisibilitySwitch,
    WarmupSwitch,
    ZoneBars,
    PlanSimilar,
  ],
  // What is switched on here is apart from the maps of the routes
  providers: [
    AddPoi,
    AttachmentsStore,
    SegmentPicker,
    FullMapView,
    MapLayers,
    PoiStore,
    { provide: POI_CHOICE, useValue: 'zonedose.poi.activities' },
    {
      provide: LAYERS_CHOICE,
      useValue: { key: 'zonedose.layers.activity', on: ['webcams'] } satisfies LayersChoice,
    },
  ],
  templateUrl: './activity-detail.html',
})
export class ActivityDetail {
  private readonly api = inject(GarminService);
  protected readonly layers = inject(MapLayers);
  protected readonly attachments = inject(AttachmentsStore);

  /** `:id` in the address, bound by the router. */
  readonly id = input.required<string>();

  protected readonly detail = signal<GarminActivityDetail | null>(null);
  protected readonly track = signal<GarminTrack | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /**
   * What an activity without a track measured; undefined while it is not known,
   * null when its file is still to be read.
   */
  protected readonly measures = signal<GarminMeasures | null | undefined>(undefined);
  protected readonly measuresFailed = signal(false);
  /** Null until they come, or when there is no such activity. */
  private readonly allLaps = signal<GarminLaps | null>(null);
  protected readonly lapsFailed = signal(false);
  /** One lap alone is the activity itself. */
  protected readonly laps = computed(() => {
    const laps = this.allLaps();
    return laps && laps.laps.length > 1 ? laps : null;
  });
  protected readonly lapsPending = computed(() => this.allLaps()?.pending ?? false);
  private readonly seconds = computed(() => (this.track() ?? this.measures())?.seconds ?? []);
  protected readonly lapMarks = computed(() => lapMarks(this.laps()?.laps ?? [], this.seconds()));
  /** The marks of the measures: those of the laps they draw. */
  protected readonly measureMarks = computed(() => {
    const from = this.rest()?.from ?? 0;
    return this.lapMarks().filter((m) => m.index >= from);
  });
  /** The activity without its warm-up; null when it cannot be told apart from the rest. */
  protected readonly withoutWarmup = computed(() => {
    const detail = this.detail();
    const laps = this.laps();
    const measured = this.track() ?? this.measures();
    return detail && laps && measured
      ? withoutWarmup(detail, laps.laps, laps.warmup_laps, measured)
      : null;
  });
  /** Off at every page opened: the figures are first of all Garmin's. */
  protected readonly leaveWarmup = signal(false);
  /** What the page is to show in place of the whole activity. */
  protected readonly rest = computed(() => (this.leaveWarmup() ? this.withoutWarmup() : null));
  /** The figures the page shows. */
  private readonly shown = computed(() => this.rest()?.detail ?? this.detail());
  private readonly ofWhole = computed(() => (this.rest() ? WHOLE : ''));
  protected readonly warmupEnd = computed(() => {
    const laps = this.rest() ? null : this.laps();
    return laps && warmupEnd(laps.laps, laps.warmup_laps, this.seconds());
  });
  /** The stretch selected on the elevation profile or on the map. */
  protected readonly picker = inject(SegmentPicker);
  /** The point under the pointer on the charts, for the map. */
  protected readonly hover = signal<number | null>(null);
  /**
   * The point of the track under the pointer on the map, for the charts. Apart
   * from `hover`: the charts answer with the nearest of the points they draw,
   * which would pull the mark on the map away from the pointer.
   */
  protected readonly mapHover = signal<number | null>(null);
  private readonly places = inject(PoiStore);
  /** The points of interest near the track, of those switched on. */
  protected readonly met = computed(() => {
    const track = this.track();
    return track ? metAlong(this.places.visible(), track) : [];
  });
  /** Those, and the one whose card is open: it can have been added just now, away from the track. */
  protected readonly metOnMap = computed(() => {
    const met = this.met().map((m) => m.poi);
    const open = this.poi()?.key;
    const apart = this.places.visible().filter((p) => p.key === open && !met.includes(p));
    return apart.length > 0 ? [...met, ...apart] : met;
  });
  /** Whether there is a list: something is switched on, and all of it has come if none is near. */
  protected readonly hasMet = computed(() => {
    const { shown, loading, failed, noPlaces } = this.places;
    return this.met().length > 0 || (shown().size > 0 && !loading() && !failed() && !noPlaces());
  });
  /** The webcams, out of the way while a place of the map or of the track is to be touched. */
  protected readonly webcams = computed(() =>
    this.adding.choosing() || this.picker.busy() ? [] : this.layers.places(),
  );
  /** The one whose popover is open on the map. */
  protected readonly openPlace = signal<PlaceId | null>(null);
  /** The one whose card is open. */
  protected readonly poi = signal<MapPoi | null>(null);
  protected readonly card = computed(() =>
    this.adding.choosing() || this.adding.mark() || this.picker.busy() ? null : this.poi(),
  );
  protected readonly adding = inject(AddPoi);
  /** The charts along the track move their pointers together. */
  protected readonly group = computed(() => `activity-${this.id()}`);

  protected readonly typeLabel = activityTypeLabel;
  protected readonly sportLabels = SPORT_LABELS;
  protected readonly badge = badge('dark');
  protected readonly alert = ALERT;
  protected readonly sectionHeading = 'text-[22px] font-bold';

  /** The page title: the activity's name or type, a placeholder while there is nothing to name. */
  protected readonly heading = computed(() => {
    const d = this.detail();
    if (d) {
      return d.activity.name || activityTypeLabel(d.activity.type);
    }
    return this.loading() || this.error() ? 'Attività' : 'Attività non trovata';
  });

  /** Whether activities of this type can have segments. */
  protected readonly hasSegments = computed(() => {
    const d = this.detail();
    return d !== null && segmentSport(d.activity) !== null;
  });

  protected readonly main = computed(() => {
    const d = this.shown();
    if (!d) {
      return [];
    }
    const a = d.activity;
    const moving = d.durations.moving_s ?? a.duration_s;
    return present([
      { label: 'Distanza', value: a.distance_m ? formatDistance(a.distance_m) : '—' },
      { label: 'Durata', value: formatDuration(a.duration_s) },
      { label: 'Tempo in movimento', value: formatDuration(d.durations.moving_s) },
      usesPace(a.sport)
        ? { label: 'Passo medio', value: formatPace(moving, a.distance_m) }
        : { label: 'Velocità media', value: formatSpeed(d.speed.average_mps) },
      usesPace(a.sport)
        ? {
            label: 'Passo corretto per pendenza',
            value: formatPaceFromSpeed(d.speed.grade_adjusted_mps),
          }
        : { label: 'Velocità massima', value: formatSpeed(d.speed.max_mps) },
      { label: 'Frequenza cardiaca media', value: formatNumber(a.average_hr, 'bpm') },
      { label: 'Frequenza cardiaca massima', value: formatNumber(a.max_hr, 'bpm') },
      { label: 'Dislivello positivo', value: formatNumber(a.elevation_gain_m, 'm') },
      { label: 'Dislivello negativo', value: formatNumber(d.elevation.loss_m, 'm') },
      { label: 'Calorie' + this.ofWhole(), value: formatNumber(a.calories, 'kcal') },
    ]);
  });

  /** Four figures in the band, the others in "Altri dati". */
  protected readonly band = computed(() => {
    const { tiles, rest } = bandFigures(this.main());
    return { tiles: tiles.map((t) => ({ label: t.label, ...splitUnit(t.value) })), rest };
  });

  /** The decorative elevation line along the bottom of the band. */
  protected readonly profilePath = computed(() => {
    const altitude = this.track()?.altitude_m;
    return altitude ? bandProfilePath(altitude, 1000, 60) : null;
  });

  protected readonly training = computed(() => {
    const t = this.detail()?.training;
    if (!t) {
      return [];
    }
    return present([
      { label: 'Effetto aerobico', value: formatNumber(t.aerobic_effect, '', 1) },
      { label: 'Effetto anaerobico', value: formatNumber(t.anaerobic_effect, '', 1) },
      { label: 'Beneficio principale', value: trainingEffectLabel(t.effect_label) },
      { label: 'Carico di allenamento', value: formatNumber(t.load) },
      { label: 'VO2 max', value: formatNumber(t.vo2max) },
    ]);
  });

  private readonly view = inject(FullMapView);
  /** The track while its map is as large as the window; an activity without one has no such map. */
  protected readonly largeTrack = computed(() => (this.view.full() ? this.track() : null));
  /** Beside the large map: what the band, "Altri dati" and the training card say. */
  protected readonly data = computed(() => [
    ...this.main(),
    ...this.training().map((f) => ({ ...f, label: f.label + this.ofWhole() })),
  ]);
  /** On a phone, always in sight under the large map. */
  protected readonly few = computed(() => {
    const labels = ['Distanza', 'Durata', 'Dislivello positivo'];
    return this.main()
      .filter((f) => labels.includes(f.label))
      .map((f) => (f.label === 'Dislivello positivo' ? { ...f, label: 'Salita' } : f));
  });
  /** One at a time under the large map. */
  protected readonly chartChoices = computed(() => [
    ...(this.hasProfile() ? [{ value: 'altitude', label: 'Altimetria' }] : []),
    ...(this.charts()?.series ?? []).map((s) => ({
      value: s.key,
      label: SHORT[s.key] ?? s.label,
    })),
  ]);

  protected readonly power = computed(() => {
    const p = this.shown()?.power;
    if (!p) {
      return [];
    }
    return present([
      { label: 'Potenza media', value: formatNumber(p.average_w, 'W') },
      { label: 'Potenza normalizzata', value: formatNumber(p.normalized_w, 'W') },
      { label: 'Potenza massima', value: formatNumber(p.max_w, 'W') },
      { label: 'TSS', value: formatNumber(p.training_stress_score) },
      { label: 'Intensity factor', value: formatNumber(p.intensity_factor, '', 2) },
    ]);
  });

  protected readonly form = computed(() => {
    const d = this.shown();
    if (!d) {
      return [];
    }
    const c = d.cadence;
    const r = d.running_dynamics;
    return present([
      {
        label: 'Cadenza media',
        value:
          c.run_average_spm !== null
            ? formatNumber(c.run_average_spm, 'passi/min')
            : formatNumber(c.bike_average_rpm, 'rpm'),
      },
      {
        label: 'Cadenza massima',
        value:
          c.run_max_spm !== null
            ? formatNumber(c.run_max_spm, 'passi/min')
            : formatNumber(c.bike_max_rpm, 'rpm'),
      },
      {
        label: 'Lunghezza del passo',
        value: r.stride_length_cm === null ? '—' : formatNumber(r.stride_length_cm / 100, 'm', 2),
      },
      { label: 'Tempo di contatto al suolo', value: formatNumber(r.ground_contact_ms, 'ms') },
      { label: 'Oscillazione verticale', value: formatNumber(r.vertical_oscillation_cm, 'cm', 1) },
      { label: 'Rapporto verticale', value: formatNumber(r.vertical_ratio, '%', 1) },
      { label: 'Respirazione media', value: formatNumber(d.respiration_avg, 'resp/min') },
      { label: 'Body Battery' + this.ofWhole(), value: formatNumber(d.body_battery_change) },
    ]);
  });

  /** The time in the heart rate zones and in the power ones, where Garmin counted some. */
  protected readonly zoneBoxes = computed(() => {
    const d = this.shown();
    if (!d) {
      return [];
    }
    const rest = this.rest();
    const track = this.track();
    const limits = (values: readonly (number | null)[] | undefined, inZone: (number | null)[]) =>
      track && values ? zoneStarts(values, track.seconds, inZone) : null;
    const boxes: {
      title: string;
      zones: Zone[];
      colours: readonly string[];
      figures: ZoneFigure[];
    }[] = [];
    const heartRate = zones(d.hr_zones_s);
    if (d.hr_zones_s && heartRate) {
      const starts = rest ? rest.hrStarts : limits(track?.heart_rate, d.hr_zones_s);
      boxes.push({
        title: 'Frequenza cardiaca',
        zones: heartRate,
        colours: HR_ZONE_COLOURS,
        figures: zoneFigures(d.activity.average_hr, d.activity.max_hr, 'bpm', d.hr_zones_s, starts),
      });
    }
    const power = zones(d.power_zones_s);
    if (d.power_zones_s && power) {
      // The limits of the best power's bars where there are any, so the two agree
      const starts = rest
        ? rest.powerStarts
        : (powerZoneStarts(d.activity.sport, d.power)?.starts ??
          limits(track?.power_w, d.power_zones_s));
      boxes.push({
        title: 'Potenza',
        zones: power,
        colours: POWER_ZONE_COLOURS,
        figures: zoneFigures(d.power.average_w, d.power.max_w, 'W', d.power_zones_s, starts),
      });
    }
    return boxes;
  });
  /** The best powers shown, with what the zones come from, which is of the whole activity. */
  protected readonly curvePower = computed(() => {
    const whole = this.detail()?.power;
    const curve = this.shown()?.power.curve ?? [];
    return whole && curve.length > 0 ? { ...whole, curve } : null;
  });

  /** The profile passes the pointer of the map on to the other charts; without it, the first of them does. */
  protected readonly hasProfile = computed(
    () => this.track()?.altitude_m.some((a) => a !== null) ?? false,
  );

  /** What the watch measured, along the track or over time; null where it measured nothing. */
  protected readonly charts = computed(() => {
    const track = this.track();
    const whole = track ?? this.measures();
    if (!whole) {
      return null;
    }
    const from = this.rest()?.from ?? 0;
    const measured = from > 0 ? measuredFrom(whole, from) : whole;
    const sport = this.detail()?.activity.sport;
    // Without a track over time: a distance estimated indoors says little
    const charts = track ? trackCharts(measured, sport) : trackCharts(measured, sport, 'time');
    const series = charts.series.filter((s) =>
      track
        ? // The altitude has its own profile, with the stretch selection
          s.key !== 'altitude'
        : // Standing at zero all the time is a sensor that was not there
          s.values.some((v) => v !== null && v !== 0),
    );
    if (series.length === 0) {
      return null;
    }
    const xs = charts.axis.values;
    // The same figure as in the band
    const average = this.shown()?.activity.average_hr;
    return {
      ...charts,
      // Of the whole track: what the map and the profile go by
      indexes: charts.indexes.map((i) => i + from),
      series: series.map((s) => (s.key === 'heart_rate' ? { ...s, average } : s)),
      // The same x scale as the elevation profile, so the pointers line up
      xRange: { min: xs[0] ?? 0, max: xs.at(-1) ?? 0 },
    };
  });

  constructor() {
    effect(() => void this.load(Number(this.id())));
    effect(() => {
      // The charts of the other layout start with nothing pointed at
      this.view.full();
      untracked(() => this.hoverMap(null));
    });
    effect(() => {
      const activity = this.detail()?.activity;
      this.layers.sport.set(activity ? segmentSport(activity) : null);
      this.picker.track.set(this.hasSegments() ? this.track() : null);
    });
  }

  protected hoverMap(index: number | null): void {
    this.mapHover.set(index);
    if (index === null) {
      this.hover.set(null);
    }
  }

  private readonly map = viewChild(TrackMap);

  /** From the map. A new one being written is not lost for a touch beside it. */
  protected pick(poi: MapPoi): void {
    if (!this.adding.form()) {
      this.adding.close();
      this.poi.set(poi);
    }
  }

  protected closePoi(): void {
    this.adding.close();
    this.poi.set(null);
  }

  /** Shows the one just saved, the latest of the person's own: switched on, or it would not be seen. */
  protected added(name: string): void {
    if (!this.places.shown().has('mine')) {
      this.places.toggle('mine');
    }
    const poi = fromMine(this.places.own()[0]);
    const track = this.track();
    const near = track !== null && metAlong([poi], track).length > 0;
    this.poi.set(poi);
    this.adding.say(
      savedText(name, true) +
        (near ? '' : ' È lontano dal tracciato: poi lo ritrovi nella Mappa dei POI.'),
    );
  }

  /** From the list: its card, and the map on it; again, and the card closes. */
  protected pickMet(poi: MapPoi): void {
    if (this.poi()?.key === poi.key) {
      this.closePoi();
      return;
    }
    this.adding.close();
    this.poi.set(poi);
    this.map()?.centre(poi.at);
  }

  private readonly segments = viewChild(ActivitySegments);

  /** A new segment has a pass in this activity. */
  protected reloadSegments(): void {
    void this.segments()?.reload();
  }

  private async load(id: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.detail.set(null);
    this.track.set(null);
    this.measures.set(undefined);
    this.measuresFailed.set(false);
    this.allLaps.set(null);
    this.leaveWarmup.set(false);
    this.lapsFailed.set(false);
    this.picker.close();
    this.openPlace.set(null);
    this.closePoi();
    this.hoverMap(null);
    try {
      if (Number.isSafeInteger(id)) {
        const [detail, track] = await Promise.all([this.api.activity(id), this.api.track(id)]);
        this.detail.set(detail);
        this.track.set(track);
        // On their own: the rest of the page does not wait for them, nor fall with them
        void this.attachments.show(detail ? { on: 'activity', id } : null);
        if (detail) {
          void this.loadLaps(id);
        }
        if (detail && !track) {
          void this.loadMeasures(id);
        }
      }
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loading.set(false);
    }
  }

  /** After a warm-up was chosen; the page can show another activity by then. */
  protected lapsChanged(laps: GarminLaps): void {
    if (laps.activity_id === Number(this.id())) {
      this.allLaps.set(laps);
      if (laps.warmup_laps === 0) {
        this.leaveWarmup.set(false);
      }
    }
  }

  /** On their own too. */
  private async loadLaps(id: number): Promise<void> {
    const current = () => Number(this.id()) === id;
    try {
      const laps = await this.api.laps(id);
      if (current()) {
        this.allLaps.set(laps);
      }
    } catch {
      if (current()) {
        this.lapsFailed.set(true);
      }
    }
  }

  /** On its own: the rest of the page does not wait for it, nor fall with it. */
  private async loadMeasures(id: number): Promise<void> {
    const current = () => Number(this.id()) === id;
    try {
      const measures = await this.api.measures(id);
      if (current()) {
        this.measures.set(measures);
      }
    } catch {
      if (current()) {
        this.measuresFailed.set(true);
      }
    }
  }
}
