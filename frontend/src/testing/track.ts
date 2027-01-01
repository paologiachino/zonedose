import type { GarminTrack } from '../app/features/garmin/garmin.service';

/** A synthetic track: a point a second, 10 m apart, climbing half a metre each. */
export function syntheticTrack(points = 1000): GarminTrack {
  const range = Array.from({ length: points }, (_, i) => i);
  return {
    activity_id: 5,
    started_at: '2026-11-01T06:30:00Z',
    coordinates: range.map((i) => [7.68 + i * 0.000127, 45.07] as [number, number]),
    seconds: range,
    altitude_m: range.map((i) => 200 + i * 0.5),
    heart_rate: range.map(() => null),
    distance_m: range.map((i) => i * 10),
    speed_mps: range.map(() => 10),
    power_w: range.map(() => null),
    cadence_rpm: range.map(() => null),
  };
}
