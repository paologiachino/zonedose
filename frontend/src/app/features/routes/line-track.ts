import type { GarminTrack } from '../garmin/garmin.service';

/** A line as the elevation profile reads a track: only places, no times. */
export function lineTrack(
  line: Pick<GarminTrack, 'coordinates' | 'altitude_m' | 'distance_m'>,
): GarminTrack {
  const none = line.coordinates.map(() => null);
  return {
    activity_id: 0,
    started_at: '',
    coordinates: line.coordinates,
    seconds: line.coordinates.map(() => 0),
    altitude_m: line.altitude_m,
    heart_rate: none,
    distance_m: line.distance_m,
    speed_mps: none,
    power_w: none,
    cadence_rpm: none,
  };
}
