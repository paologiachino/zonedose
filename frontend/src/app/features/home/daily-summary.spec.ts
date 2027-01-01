import type { GarminDaily } from '../garmin/garmin.service';
import { dayLabel, localDate, periodRange, seriesByDay, summarize } from './daily-summary';

function day(date: string, fields: Partial<GarminDaily> = {}): GarminDaily {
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
    ...fields,
  };
}

const TODAY = '2026-12-07';

describe('periodRange', () => {
  it('computes the range from the local date', () => {
    expect(periodRange(7, new Date(2026, 11, 7, 0, 30))).toEqual({
      from: '2026-12-01',
      to: '2026-12-07',
    });
  });

  it('steps by calendar days across a daylight-saving change', () => {
    expect(periodRange(30, new Date(2026, 10, 2, 12)).from).toBe('2026-10-04');
    expect(periodRange(7, new Date(2026, 2, 30, 0, 30)).from).toBe('2026-03-24');
  });
});

describe('localDate', () => {
  it('pads month and day', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('dayLabel', () => {
  it('labels days', () => {
    expect(dayLabel('2026-12-07', TODAY)).toBe('oggi');
    expect(dayLabel('2026-12-06', TODAY)).toBe('ieri');
    expect(dayLabel('2026-12-01', TODAY)).toBe('mar 1 dic');
  });
});

describe('summarize', () => {
  it('takes overnight values from the latest day that has them', () => {
    const s = summarize(
      [
        day('2026-12-06', { hrv_last_night: 58, hrv_status: 'BALANCED' }),
        day('2026-12-07', { hrv_last_night: 62, hrv_status: 'UNBALANCED' }),
      ],
      TODAY,
    );
    expect(s.hrv.lastNight).toEqual({ value: 62, date: '2026-12-07' });
    expect(s.hrv.status).toBe('UNBALANCED');
  });

  it('takes HRV details and sleep stages from the day of their headline value', () => {
    const s = summarize(
      [
        day('2026-12-06', {
          hrv_last_night: 58,
          hrv_weekly_avg: 55,
          hrv_balanced_low: 45,
          hrv_balanced_high: 70,
          sleep_score: 80,
          sleep_quality: 'GOOD',
          sleep_s: 27000,
          deep_sleep_s: 5000,
          light_sleep_s: 15000,
          rem_sleep_s: 6000,
          awake_s: 1000,
        }),
        day('2026-12-07', { hrv_weekly_avg: 99, sleep_quality: 'POOR', deep_sleep_s: 1 }),
      ],
      TODAY,
    );
    expect(s.hrv).toEqual({
      lastNight: { value: 58, date: '2026-12-06' },
      status: null,
      weeklyAvg: 55,
      low: 45,
      high: 70,
    });
    expect(s.sleep).toEqual({
      score: { value: 80, date: '2026-12-06' },
      quality: 'GOOD',
      total_s: 27000,
      deep_s: 5000,
      light_s: 15000,
      rem_s: 6000,
      awake_s: 1000,
    });
  });

  it('takes daily totals from the latest complete day', () => {
    const s = summarize(
      [
        day('2026-12-06', {
          steps: 11482,
          stress_avg: 31,
          body_battery_low: 12,
          body_battery_drained: 70,
        }),
        day('2026-12-07', {
          steps: 1200,
          stress_avg: 20,
          body_battery_low: 80,
          body_battery_drained: 5,
        }),
      ],
      TODAY,
    );
    expect(s.steps).toEqual({ value: 11482, date: '2026-12-06' });
    expect(s.stress).toEqual({ value: 31, date: '2026-12-06' });
    expect(s.bodyBattery.low).toEqual({ value: 12, date: '2026-12-06' });
    expect(s.bodyBattery.drained).toBe(70);
  });

  it('takes Body Battery high and charged from the latest day, today included', () => {
    const s = summarize(
      [day('2026-12-07', { body_battery_high: 90, body_battery_charged: 60 })],
      TODAY,
    );
    expect(s.bodyBattery.high).toEqual({ value: 90, date: '2026-12-07' });
    expect(s.bodyBattery.charged).toBe(60);
  });

  it('takes VO2max from the latest non-null value, today included', () => {
    const s = summarize(
      [day('2026-12-05', { vo2max: 50 }), day('2026-12-07', { vo2max: 52 }), day('2026-12-07')],
      TODAY,
    );
    expect(s.vo2max).toEqual({ value: 52, date: '2026-12-07' });
  });

  it('compares resting HR with the other days of the period', () => {
    const s = summarize(
      [
        day('2026-12-05', { resting_hr: 50 }),
        day('2026-12-06', { resting_hr: 52 }),
        day('2026-12-07', { resting_hr: 48 }),
      ],
      TODAY,
    );
    expect(s.restingHr).toEqual({
      value: { value: 48, date: '2026-12-07' },
      periodAvg: 51,
      delta: -3,
    });
  });

  it('leaves the resting HR comparison empty without other days', () => {
    const s = summarize([day('2026-12-07', { resting_hr: 48 })], TODAY);
    expect(s.restingHr.value).toEqual({ value: 48, date: '2026-12-07' });
    expect(s.restingHr.periodAvg).toBeNull();
    expect(s.restingHr.delta).toBeNull();
  });

  it('returns nulls for an empty period', () => {
    const s = summarize([], TODAY);
    expect(s.hrv.lastNight).toBeNull();
    expect(s.sleep.score).toBeNull();
    expect(s.bodyBattery).toEqual({ high: null, charged: null, low: null, drained: null });
    expect(s.restingHr).toEqual({ value: null, periodAvg: null, delta: null });
    expect(s.stress).toBeNull();
    expect(s.steps).toBeNull();
    expect(s.vo2max).toBeNull();
  });

  it('never estimates a total that only today has', () => {
    const s = summarize([day('2026-12-07', { steps: 1200 })], TODAY);
    expect(s.steps).toBeNull();
  });
});

describe('seriesByDay', () => {
  it('fills missing days with null in a series', () => {
    const rows = [day('2026-12-02', { hrv_last_night: 62 })];
    expect(seriesByDay(rows, 'hrv_last_night', '2026-12-01', '2026-12-03')).toEqual([
      null,
      62,
      null,
    ]);
  });

  it('has one entry per calendar day across a daylight-saving change', () => {
    expect(seriesByDay([], 'steps', '2026-10-24', '2026-10-27')).toHaveLength(4);
    expect(seriesByDay([], 'steps', '2026-03-28', '2026-03-31')).toHaveLength(4);
  });
});
