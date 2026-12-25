import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';

import { PageSection } from '../../shared/page-section';
import { SectionMenu } from '../../shared/section-menu';
import { FigureList } from '../../shared/ui/figure-list';
import { FigureTile } from '../../shared/ui/figure-tile';
import { PageBand } from '../../shared/ui/page-band';
import { ALERT, badge, LINK } from '../../shared/ui/ui-classes';
import {
  describeGarminError,
  GarminActivityDetail,
  GarminService,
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
  SPORT_LABELS,
  trackCharts,
  trainingEffectLabel,
  usesPace,
  Zone,
  zones,
} from './format';
import { ActivitySegments } from '../segments/activity-segments';
import { SegmentForm } from '../segments/segment-form';
import { segmentSport } from '../segments/segments.format';
import { ConditionsStore } from '../routes/conditions.store';
import { StationPopover } from '../routes/station-popover';
import { ComparePicker } from './compare-picker';
import { PowerCurve, powerZoneStarts } from './power-curve';
import { ElevationProfileView } from './elevation-profile';
import { TrackRange } from './elevation';
import { TrackCharts } from './track-charts';
import { TrackMap } from './track-map';
import { TrainingEffectPanel } from './training-effect-card';
import { VisibilitySwitch } from './visibility-switch';
import { ZoneBars } from './zone-bars';
import { ZoneFigure, zoneFigures, zoneStarts } from './zone-figures';
import { bandFigures, bandProfilePath, Figure, splitUnit } from './detail-figures';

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
    ComparePicker,
    DatePipe,
    ElevationProfileView,
    FigureList,
    FigureTile,
    PageBand,
    PageSection,
    PowerCurve,
    SectionMenu,
    SegmentForm,
    StationPopover,
    TrackCharts,
    TrackMap,
    TrainingEffectPanel,
    VisibilitySwitch,
    ZoneBars,
  ],
  providers: [ConditionsStore],
  templateUrl: './activity-detail.html',
})
export class ActivityDetail {
  private readonly api = inject(GarminService);
  private readonly weather = inject(ConditionsStore);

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
  /** The stretch selected on the elevation profile and the point under the pointer, for the map. */
  protected readonly selection = signal<TrackRange | null>(null);
  protected readonly hover = signal<number | null>(null);
  /**
   * The point of the track under the pointer on the map, for the charts. Apart
   * from `hover`: the charts answer with the nearest of the points they draw,
   * which would pull the mark on the map away from the pointer.
   */
  protected readonly mapHover = signal<number | null>(null);
  /** The weather stations near the track, with what they measure now. */
  protected readonly stations = this.weather.places;
  /** The one whose popover is open on the map. */
  protected readonly station = signal<number | null>(null);
  protected readonly weatherSource = computed(() => this.weather.answer()?.source);
  /** The charts along the track move their pointers together. */
  protected readonly group = computed(() => `activity-${this.id()}`);

  protected readonly typeLabel = activityTypeLabel;
  protected readonly sportLabels = SPORT_LABELS;
  protected readonly badge = badge('dark');
  protected readonly alert = ALERT;
  protected readonly link = LINK;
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
    const d = this.detail();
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
      { label: 'Calorie', value: formatNumber(a.calories, 'kcal') },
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

  protected readonly power = computed(() => {
    const p = this.detail()?.power;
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
    const d = this.detail();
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
      { label: 'Body Battery', value: formatNumber(d.body_battery_change) },
    ]);
  });

  /** The time in the heart rate zones and in the power ones, where Garmin counted some. */
  protected readonly zoneBoxes = computed(() => {
    const d = this.detail();
    if (!d) {
      return [];
    }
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
      const starts = limits(track?.heart_rate, d.hr_zones_s);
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
      const starts =
        powerZoneStarts(d.activity.sport, d.power)?.starts ??
        limits(track?.power_w, d.power_zones_s);
      boxes.push({
        title: 'Potenza',
        zones: power,
        colours: POWER_ZONE_COLOURS,
        figures: zoneFigures(d.power.average_w, d.power.max_w, 'W', d.power_zones_s, starts),
      });
    }
    return boxes;
  });
  protected readonly powerCurve = computed(() => this.detail()?.power.curve ?? []);

  /** The profile passes the pointer of the map on to the other charts; without it, the first of them does. */
  protected readonly hasProfile = computed(
    () => this.track()?.altitude_m.some((a) => a !== null) ?? false,
  );

  /** What the watch measured, along the track or over time; null where it measured nothing. */
  protected readonly charts = computed(() => {
    const track = this.track();
    const measured = track ?? this.measures();
    if (!measured) {
      return null;
    }
    const sport = this.detail()?.activity.sport;
    // Without a track over time: a distance estimated indoors says little
    const charts = track ? trackCharts(track, sport) : trackCharts(measured, sport, 'time');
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
    // Garmin's average, the same figure as in the band
    const average = this.detail()?.activity.average_hr;
    return {
      ...charts,
      series: series.map((s) => (s.key === 'heart_rate' ? { ...s, average } : s)),
      // The same x scale as the elevation profile, so the pointers line up
      xRange: { min: xs[0] ?? 0, max: xs.at(-1) ?? 0 },
    };
  });

  constructor() {
    effect(() => void this.load(Number(this.id())));
  }

  protected hoverMap(index: number | null): void {
    this.mapHover.set(index);
    if (index === null) {
      this.hover.set(null);
    }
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
    this.selection.set(null);
    this.station.set(null);
    this.weather.clear();
    this.hoverMap(null);
    try {
      if (Number.isSafeInteger(id)) {
        const [detail, track] = await Promise.all([this.api.activity(id), this.api.track(id)]);
        this.detail.set(detail);
        this.track.set(track);
        if (detail && track) {
          // On its own: the page does not wait for it
          this.weather.show(id, 'activity');
        } else if (detail) {
          void this.loadMeasures(id);
        }
      }
    } catch (error) {
      this.error.set(describeGarminError(error, 'load'));
    } finally {
      this.loading.set(false);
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
