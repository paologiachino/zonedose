import type {
  GarminCurve,
  GarminDaily,
  GarminDayDetail,
} from '../app/features/garmin/garmin.service';

/** A day with nothing measured; tests fill in what they need. Synthetic data only. */
export function daily(date: string, values: Partial<GarminDaily> = {}): GarminDaily {
  return {
    date,
    resting_hr: null,
    stress_avg: null,
    body_battery_high: null,
    body_battery_low: null,
    body_battery_charged: null,
    body_battery_drained: null,
    steps: null,
    hrv_status: null,
    hrv_last_night: null,
    hrv_weekly_avg: null,
    hrv_balanced_low: null,
    hrv_balanced_high: null,
    sleep_score: null,
    sleep_quality: null,
    sleep_s: null,
    deep_sleep_s: null,
    light_sleep_s: null,
    rem_sleep_s: null,
    awake_s: null,
    vo2max: null,
    ...values,
  };
}

export function dayDetail(date: string, values: Partial<GarminDayDetail> = {}): GarminDayDetail {
  return {
    ...daily(date),
    hr_min: null,
    hr_max: null,
    hrv_5min_high: null,
    sleep_start: null,
    sleep_end: null,
    awake_count: null,
    nap_s: null,
    sleep_respiration: null,
    sleep_hr: null,
    sleep_spo2_avg: null,
    sleep_spo2_min: null,
    sleep_scores: [],
    ...values,
  };
}

export function curve(date: string, values: Partial<GarminCurve> = {}): GarminCurve {
  return { date, curve: 'hrv', times: [], values: [], events: [], ...values };
}
