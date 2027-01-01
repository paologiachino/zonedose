import type {
  ActivitySegment,
  ListedSegment,
  SegmentDetail,
  SegmentPass,
} from '../app/features/segments/segments.service';

/** Synthetic segments for the tests: a climb of 3.2 km at 6.1%. */
export function segment(changes: Partial<ListedSegment> = {}): ListedSegment {
  return {
    id: 7,
    sport: 'cycling',
    kind: 'custom',
    status: 'confirmed',
    name: 'Synthetic climb',
    length_m: 3200,
    gain_m: 200,
    loss_m: 5,
    average_grade: 6.1,
    complete: true,
    created_at: '2026-12-13T08:00:00Z',
    passes: 2,
    best_s: 702,
    last_pass_at: '2026-10-03T08:00:00Z',
    coordinates: [
      [7.68, 45.07],
      [7.7, 45.09],
    ],
    ...changes,
  };
}

/** The same climb as the hourly task proposes it: without a name. */
export function proposal(changes: Partial<ListedSegment> = {}): ListedSegment {
  return segment({ id: 20, kind: 'climb', status: 'proposed', name: '', passes: 7, ...changes });
}

export function pass(changes: Partial<SegmentPass> = {}): SegmentPass {
  return {
    activity_id: 11,
    activity_name: 'Synthetic ride',
    activity_type: 'road_biking',
    number: 1,
    start_time: '2026-09-12T08:00:00Z',
    seconds: 702,
    moving_s: 702,
    distance_m: 3205,
    average_speed_mps: 4.56,
    average_power_w: 268,
    rank: 1,
    behind_s: 0,
    ...changes,
  };
}

export function segmentDetail(changes: Partial<SegmentDetail> = {}): SegmentDetail {
  return {
    ...segment(),
    coordinates: [
      [7.68, 45.07],
      [7.69, 45.08],
      [7.7, 45.09],
    ],
    distance_m: [0, 1600, 3200],
    altitude_m: [300, 400, 495],
    ranking: [
      pass(),
      pass({
        activity_id: 12,
        start_time: '2026-10-03T08:00:00Z',
        seconds: 718,
        moving_s: 711,
        average_speed_mps: 4.45,
        average_power_w: null,
        rank: 2,
        behind_s: 16,
      }),
    ],
    ...changes,
  };
}

export function activitySegment(changes: Partial<ActivitySegment> = {}): ActivitySegment {
  return {
    segment_id: 7,
    name: 'Synthetic climb',
    sport: 'cycling',
    kind: 'custom',
    length_m: 3200,
    average_grade: 6.1,
    number: 1,
    start_time: '2026-10-03T08:00:00Z',
    seconds: 718,
    moving_s: 711,
    average_speed_mps: 4.45,
    average_power_w: null,
    rank: 2,
    of: 7,
    behind_s: 16,
    ...changes,
  };
}
