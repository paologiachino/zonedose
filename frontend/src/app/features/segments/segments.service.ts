import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** The sports that have segments (SegmentSports in the backend). */
export type SegmentSport = 'cycling' | 'cross_country_skiing' | 'hiking';

/** One item of GET /api/garmin/segments: the user's own, never anyone else's. */
export interface Segment {
  id: number;
  sport: SegmentSport;
  kind: 'climb' | 'flat' | 'custom';
  status: 'proposed' | 'confirmed' | 'dismissed';
  /** Empty for a proposal. */
  name: string;
  length_m: number;
  gain_m: number | null;
  loss_m: number | null;
  /** Percent. */
  average_grade: number | null;
  /** False while some past activity has not been compared with it yet. */
  complete: boolean;
  created_at: string;
  passes: number;
  best_s: number | null;
  last_pass_at: string | null;
}

/** A segment as the two lists give it: with its line, simplified for a map of them all. */
export interface ListedSegment extends Segment {
  /** [longitude, latitude], only the points that bend the line. */
  coordinates: [number, number][];
}

/** A pass in the ranking of a segment. */
export interface SegmentPass {
  activity_id: number;
  activity_name: string | null;
  activity_type: string | null;
  /** Tells the laps of one activity apart, from 1. */
  number: number;
  start_time: string;
  /** Stops included: the ranking goes by this. */
  seconds: number;
  moving_s: number;
  distance_m: number;
  average_speed_mps: number;
  average_power_w: number | null;
  rank: number;
  /** The gap from the best time. */
  behind_s: number;
}

/** GET /api/garmin/segments/{id}: the line, point by point, and the passes, fastest first. */
export interface SegmentDetail extends Segment {
  /** [longitude, latitude], as in GeoJSON. */
  coordinates: [number, number][];
  distance_m: number[];
  altitude_m: (number | null)[];
  ranking: SegmentPass[];
}

/** One item of GET /api/garmin/activities/{id}/segments: a pass and its place on its segment. */
export interface ActivitySegment {
  segment_id: number;
  name: string;
  sport: SegmentSport;
  kind: Segment['kind'];
  length_m: number;
  average_grade: number | null;
  number: number;
  start_time: string;
  seconds: number;
  moving_s: number;
  average_speed_mps: number;
  average_power_w: number | null;
  rank: number;
  /** How many passes the segment has. */
  of: number;
  behind_s: number;
}

/** The stretch between two points of an activity's track, by index. */
export interface NewSegment {
  activity_id: number;
  from: number;
  to: number;
  name: string;
}

/** Where the new ends of a segment are: a stretch of an activity's track. */
export type SegmentStretch = Omit<NewSegment, 'name'>;

const BASE = '/api/garmin/segments';

function isMissing(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 404;
}

/** Calls to the segments API (GarminSegmentsController). */
@Injectable({ providedIn: 'root' })
export class SegmentsService {
  private readonly http = inject(HttpClient);

  /** The confirmed ones, newest first. */
  list(): Promise<ListedSegment[]> {
    return firstValueFrom(this.http.get<ListedSegment[]>(BASE));
  }

  /** Stretches worth a segment, the most covered first, a few at a time. */
  proposals(): Promise<ListedSegment[]> {
    return firstValueFrom(this.http.get<ListedSegment[]>(`${BASE}?status=proposed`));
  }

  confirm(id: number, name: string): Promise<Segment> {
    return firstValueFrom(this.http.patch<Segment>(`${BASE}/${id}`, { status: 'confirmed', name }));
  }

  /** Refuses a proposal for good; one already gone is fine. */
  async dismiss(id: number): Promise<void> {
    try {
      await firstValueFrom(this.http.patch<void>(`${BASE}/${id}`, { status: 'dismissed' }));
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }
  }

  /** One segment, or null when there is none with that id. */
  async get(id: number): Promise<SegmentDetail | null> {
    try {
      return await firstValueFrom(this.http.get<SegmentDetail>(`${BASE}/${id}`));
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  /** The answer already has the passes of the past activities. */
  create(segment: NewSegment): Promise<SegmentDetail> {
    return firstValueFrom(this.http.post<SegmentDetail>(BASE, segment));
  }

  /** Moves the two ends; the answer already has the passes found again. */
  moveEnds(id: number, stretch: SegmentStretch): Promise<SegmentDetail> {
    return firstValueFrom(this.http.put<SegmentDetail>(`${BASE}/${id}/line`, stretch));
  }

  rename(id: number, name: string): Promise<Segment> {
    return firstValueFrom(this.http.patch<Segment>(`${BASE}/${id}`, { name }));
  }

  /** Deletes the segment and its passes; one already gone is fine. */
  async delete(id: number): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<void>(`${BASE}/${id}`));
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }
  }

  /** The passes of one activity, in the order they were covered. */
  async ofActivity(activityId: number): Promise<ActivitySegment[]> {
    try {
      return await firstValueFrom(
        this.http.get<ActivitySegment[]>(`/api/garmin/activities/${activityId}/segments`),
      );
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }
}
