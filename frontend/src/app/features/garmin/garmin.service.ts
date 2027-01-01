import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** GET /api/garmin/key: whether a key is saved and how the last sync went. Never the key. */
export interface GarminKeyStatus {
  connected: boolean;
  created_at: string | null;
  updated_at: string | null;
  last_sync_at: string | null;
  last_sync_error: string | null;
  key_rejected: boolean;
}

/** POST /api/garmin/sync. */
export interface GarminSyncResult {
  fetched: number;
  added: number;
  /** Changed on Garmin since the last sync. */
  updated: number;
  /** Deleted on Garmin since the last sync. */
  removed: number;
  tracks_added: number;
  synced_at: string;
}

/** Who may see an activity: other approved accounts, once its owner consents to share. */
export type Visibility = 'private' | 'public';

/** GET /api/garmin/sharing: the consent to share (null: none) and the visibility of new activities. */
export interface GarminSharing {
  consented_at: string | null;
  default_visibility: Visibility;
}

/** One item of GET /api/garmin/activities. */
export interface GarminActivity {
  id: number;
  name: string | null;
  type: string | null;
  sport: Sport;
  start_time: string;
  duration_s: number | null;
  distance_m: number | null;
  elevation_gain_m: number | null;
  average_hr: number | null;
  max_hr: number | null;
  calories: number | null;
  start_lat: number | null;
  start_lon: number | null;
  has_track: boolean;
  visibility: Visibility;
}

/** One item of GET /api/garmin/activities/{id}/similar. */
export interface GarminSimilarActivity extends GarminActivity {
  /** Starts, ends and path close to the reference's. */
  same_route: boolean;
}

/** GET /api/garmin/activities/{id}/track: arrays aligned point by point. */
export interface GarminTrack {
  activity_id: number;
  started_at: string;
  /** [longitude, latitude], as in GeoJSON. */
  coordinates: [number, number][];
  seconds: number[];
  altitude_m: (number | null)[];
  heart_rate: (number | null)[];
  /** From the start, as the watch measured it. */
  distance_m: (number | null)[];
  speed_mps: (number | null)[];
  power_w: (number | null)[];
  /** As the FIT file has it: for running, strides of one foot (steps per minute are twice that). */
  cadence_rpm: (number | null)[];
}

/** What a watch measured over time: arrays aligned point by point. */
export type MeasuresOverTime = Pick<
  GarminTrack,
  'seconds' | 'heart_rate' | 'distance_m' | 'speed_mps' | 'power_w' | 'cadence_rpm'
>;

/**
 * GET /api/garmin/activities/{id}/measures, for an activity without a track:
 * all empty when its file has none.
 */
export interface GarminMeasures extends MeasuresOverTime {
  activity_id: number;
}

/** One lap of GarminLaps: null where the watch measured nothing. */
export interface GarminLap {
  number: number;
  /** On the clock of the track's (or the measures') `seconds`; negative if begun before them. */
  start_s: number;
  /** With the pauses. */
  elapsed_s: number;
  /** Without them. */
  timer_s: number | null;
  distance_m: number | null;
  average_hr: number | null;
  max_hr: number | null;
  average_power_w: number | null;
  max_power_w: number | null;
  /** As the FIT file has it: for running, strides of one foot. */
  average_cadence_rpm: number | null;
  elevation_gain_m: number | null;
  elevation_loss_m: number | null;
  intensity: string | null;
}

/** GET /api/garmin/activities/{id}/laps. */
export interface GarminLaps {
  activity_id: number;
  /** Garmin counts some, still to be fetched with a sync. */
  pending: boolean;
  /** How many from the start are warm-up: chosen, or as the file says. */
  warmup_laps: number;
  laps: GarminLap[];
}

/** Zonedose's sport categories (GarminSports in the backend). */
export type Sport =
  'running' | 'cycling' | 'swimming' | 'walking' | 'fitness' | 'water' | 'winter' | 'other';

/** GET /api/garmin/sports: the user's categories, in a fixed order. */
export interface GarminSport {
  sport: Sport;
  count: number;
  types: { type: string; count: number }[];
}

/** Filters of the activity list; absent means no condition. Dates as YYYY-MM-DD. */
export interface ActivityFilter {
  q?: string;
  sport?: Sport;
  type?: string;
  from?: string;
  to?: string;
}

/** GET /api/garmin/activities/{id}: the list's fields and Garmin's other figures. */
export interface GarminActivityDetail {
  activity: GarminActivity;
  durations: { moving_s: number | null; elapsed_s: number | null };
  elevation: { loss_m: number | null; min_m: number | null; max_m: number | null };
  speed: { average_mps: number | null; max_mps: number | null; grade_adjusted_mps: number | null };
  cadence: {
    run_average_spm: number | null;
    run_max_spm: number | null;
    bike_average_rpm: number | null;
    bike_max_rpm: number | null;
  };
  running_dynamics: {
    stride_length_cm: number | null;
    ground_contact_ms: number | null;
    vertical_oscillation_cm: number | null;
    vertical_ratio: number | null;
  };
  power: {
    average_w: number | null;
    max_w: number | null;
    normalized_w: number | null;
    training_stress_score: number | null;
    intensity_factor: number | null;
    curve: { seconds: number; watts: number }[] | null;
  };
  training: {
    aerobic_effect: number | null;
    anaerobic_effect: number | null;
    effect_label: string | null;
    load: number | null;
    vo2max: number | null;
  };
  hr_zones_s: (number | null)[] | null;
  power_zones_s: (number | null)[] | null;
  respiration_avg: number | null;
  body_battery_change: number | null;
}

/** Garmin's HRV status for a night. */
export type HrvStatus = 'BALANCED' | 'UNBALANCED' | 'LOW' | 'POOR' | 'NONE';

/** Garmin's verdict on a night's sleep. */
export type SleepQuality = 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR';

/** One item of GET /api/garmin/daily: a day's health metrics, null where the watch measured nothing. */
export interface GarminDaily {
  /** Local calendar day, yyyy-MM-dd. */
  date: string;
  resting_hr: number | null;
  stress_avg: number | null;
  body_battery_high: number | null;
  body_battery_low: number | null;
  body_battery_charged: number | null;
  body_battery_drained: number | null;
  steps: number | null;
  hrv_status: HrvStatus | null;
  hrv_last_night: number | null;
  hrv_weekly_avg: number | null;
  hrv_balanced_low: number | null;
  hrv_balanced_high: number | null;
  sleep_score: number | null;
  sleep_quality: SleepQuality | null;
  sleep_s: number | null;
  deep_sleep_s: number | null;
  light_sleep_s: number | null;
  rem_sleep_s: number | null;
  awake_s: number | null;
  vo2max: number | null;
}

/** A component of the sleep score, under Garmin's name for it. */
export interface GarminSleepScore {
  key: string;
  value: number | null;
  quality: string | null;
  optimal_low: number | null;
  optimal_high: number | null;
}

/**
 * GET /api/garmin/daily/{date}: the day with the figures only its pages show.
 * Times are the watch's clock, without an offset.
 */
export interface GarminDayDetail extends GarminDaily {
  hr_min: number | null;
  hr_max: number | null;
  hrv_5min_high: number | null;
  sleep_start: string | null;
  sleep_end: string | null;
  awake_count: number | null;
  nap_s: number | null;
  sleep_respiration: number | null;
  sleep_hr: number | null;
  sleep_spo2_avg: number | null;
  sleep_spo2_min: number | null;
  sleep_scores: GarminSleepScore[];
}

export type GarminCurveName = 'hrv' | 'body-battery' | 'heart-rate';

/** What charged or drained the Body Battery, and by how many points. */
export interface GarminCurveEvent {
  type: string;
  start: string;
  duration_s: number;
  impact: number | null;
}

/** The readings within a day: times (the watch's clock, no offset) and values aligned, null for a gap. */
export interface GarminCurve {
  date: string;
  curve: GarminCurveName;
  times: string[];
  values: (number | null)[];
  events: GarminCurveEvent[];
}

const BASE = '/api/garmin';

/** Calls to the Garmin API (src/Modules/Zonedose.Garmin/Controllers). */
@Injectable({ providedIn: 'root' })
export class GarminService {
  private readonly http = inject(HttpClient);

  keyStatus(): Promise<GarminKeyStatus> {
    return firstValueFrom(this.http.get<GarminKeyStatus>(`${BASE}/key`));
  }

  saveKey(apiKey: string): Promise<GarminKeyStatus> {
    return firstValueFrom(this.http.put<GarminKeyStatus>(`${BASE}/key`, { api_key: apiKey }));
  }

  deleteKey(): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${BASE}/key`));
  }

  sharing(): Promise<GarminSharing> {
    return firstValueFrom(this.http.get<GarminSharing>(`${BASE}/sharing`));
  }

  saveSharing(consent: boolean, defaultVisibility: Visibility): Promise<GarminSharing> {
    return firstValueFrom(
      this.http.put<GarminSharing>(`${BASE}/sharing`, {
        consent,
        default_visibility: defaultVisibility,
      }),
    );
  }

  /** Makes public the activities whose visibility came from the default; returns how many changed. */
  async publishAll(): Promise<number> {
    const result = await firstValueFrom(
      this.http.post<{ changed: number }>(`${BASE}/sharing/publish-all`, null),
    );
    return result.changed;
  }

  setVisibility(activityId: number, visibility: Visibility): Promise<GarminActivity> {
    return firstValueFrom(
      this.http.patch<GarminActivity>(`${BASE}/activities/${activityId}`, { visibility }),
    );
  }

  sync(): Promise<GarminSyncResult> {
    return firstValueFrom(this.http.post<GarminSyncResult>(`${BASE}/sync`, null));
  }

  /** Newest first; `before` (a start_time) asks for the page after it. */
  activities(
    limit: number,
    before?: string,
    filter: ActivityFilter = {},
  ): Promise<GarminActivity[]> {
    const params: Record<string, string> = { limit: String(limit) };
    if (before) {
      params['before'] = before;
    }
    for (const [name, value] of Object.entries(filter)) {
      if (value) {
        params[name] = value;
      }
    }
    return firstValueFrom(this.http.get<GarminActivity[]>(`${BASE}/activities`, { params }));
  }

  /** Oldest first, only the days with data; `from` and `to` are yyyy-MM-dd and inclusive. */
  daily(from: string, to: string): Promise<GarminDaily[]> {
    return firstValueFrom(this.http.get<GarminDaily[]>(`${BASE}/daily`, { params: { from, to } }));
  }

  /** One day with every stored figure; all null when there is nothing. */
  day(date: string): Promise<GarminDayDetail> {
    return firstValueFrom(this.http.get<GarminDayDetail>(`${BASE}/daily/${date}`));
  }

  /** The readings within a day; the first time the backend asks Garmin for them, so it can be slow. */
  curve(date: string, curve: GarminCurveName): Promise<GarminCurve> {
    return firstValueFrom(this.http.get<GarminCurve>(`${BASE}/daily/${date}/curves/${curve}`));
  }

  sports(): Promise<GarminSport[]> {
    return firstValueFrom(this.http.get<GarminSport[]>(`${BASE}/sports`));
  }

  /** One activity with all its figures, or null when there is none with that id. */
  async activity(activityId: number): Promise<GarminActivityDetail | null> {
    try {
      return await firstValueFrom(
        this.http.get<GarminActivityDetail>(`${BASE}/activities/${activityId}`),
      );
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  /**
   * The user's other activities of the same sport, same route first, then the
   * closest distance; empty when the activity is not found.
   */
  async similar(activityId: number, limit = 20): Promise<GarminSimilarActivity[]> {
    try {
      return await firstValueFrom(
        this.http.get<GarminSimilarActivity[]>(`${BASE}/activities/${activityId}/similar`, {
          params: { limit: String(limit) },
        }),
      );
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 404) {
        return [];
      }
      throw error;
    }
  }

  /** The track, or null when the activity has none. */
  track(activityId: number): Promise<GarminTrack | null> {
    return this.orNull<GarminTrack>(`${BASE}/activities/${activityId}/track`);
  }

  /** The measures of an activity without a track, or null when its file is still to be read. */
  measures(activityId: number): Promise<GarminMeasures | null> {
    return this.orNull<GarminMeasures>(`${BASE}/activities/${activityId}/measures`);
  }

  /** The laps, or null when there is no such activity. */
  laps(activityId: number): Promise<GarminLaps | null> {
    return this.orNull<GarminLaps>(`${BASE}/activities/${activityId}/laps`);
  }

  /** Remembers how many laps from the start are warm-up. */
  setWarmup(activityId: number, laps: number): Promise<GarminLaps> {
    return firstValueFrom(
      this.http.put<GarminLaps>(`${BASE}/activities/${activityId}/laps/warmup`, { laps }),
    );
  }

  private async orNull<T>(url: string): Promise<T | null> {
    try {
      return await firstValueFrom(this.http.get<T>(url));
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 404) {
        return null;
      }
      throw error;
    }
  }
}

/** What the person was doing when the backend refused, to word the message. */
export type GarminAction = 'save' | 'sync' | 'delete' | 'load';

/**
 * The backend's refusal as a sentence in Italian (the backend answers in
 * English for developers). Anything unexpected falls back to a generic message.
 */
export function describeGarminError(error: unknown, action: GarminAction): string {
  if (!(error instanceof HttpErrorResponse)) {
    return 'Operazione non riuscita. Riprova.';
  }
  const detail = typeof error.error?.detail === 'string' ? error.error.detail : '';
  switch (error.status) {
    case 422:
      return detail.startsWith('api_key must')
        ? 'Questa non sembra una chiave Garmin: copiala di nuovo da Garmin Connect, per intero.'
        : 'Garmin ha rifiutato la chiave: controlla di averla copiata per intero e che non sia scaduta o revocata.';
    case 409:
      return 'Garmin ha rifiutato la chiave salvata: probabilmente è scaduta o è stata revocata. Creane una nuova su Garmin Connect e salvala qui.';
    case 502:
      return action === 'save'
        ? 'Garmin non risponde, quindi non è stato possibile verificare la chiave: non è stata salvata. Riprova più tardi.'
        : 'Garmin non risponde in questo momento. Riprova più tardi.';
    case 404:
      return action === 'sync' ? 'Nessuna chiave Garmin salvata.' : 'Nessuna chiave da scollegare.';
    case 0:
      return 'Il server non risponde. Riprova tra poco.';
    default:
      return 'Operazione non riuscita. Riprova.';
  }
}
