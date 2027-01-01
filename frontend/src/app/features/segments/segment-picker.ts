import { computed, Injectable, signal } from '@angular/core';

import type { TrackRange } from '../activities/elevation';
import type { GarminTrack } from '../garmin/garmin.service';
import { distances, stretchBetween } from './stretch';

/**
 * The stretch of an activity chosen for a new segment, for a page that provides it: on the
 * elevation profile, or by touching its two ends on the map. The normal page and the large map
 * share it, so it is not lost going from one to the other.
 */
@Injectable()
export class SegmentPicker {
  /** The track to choose on; null where a segment cannot be created. */
  readonly track = signal<GarminTrack | null>(null);
  private readonly along = computed(() => {
    const track = this.track();
    return track ? distances(track) : [];
  });

  /** Which end the next touch on the map is. */
  readonly step = signal<'from' | 'to' | null>(null);
  /** Every time the track passes the first place. */
  private readonly starts = signal<readonly number[]>([]);
  /** The second place was the same as the first. */
  readonly samePlace = signal(false);
  readonly range = signal<TrackRange | null>(null);
  /** The form is open. */
  readonly writing = signal(false);
  /** Chosen on the map: leaving the form leaves the stretch too. */
  private fromMap = false;

  /** The first place, to be marked until there is the second. */
  readonly start = computed(() => (this.step() === 'to' ? (this.starts()[0] ?? null) : null));
  /** There is something to do, or to say, about a segment. */
  readonly active = computed(() => this.step() !== null || this.range() !== null);
  /** In the middle of it: nothing else is asked of the map meanwhile. */
  readonly busy = computed(() => this.step() !== null || (this.range() !== null && this.writing()));

  /** The button of the map: asks for the two ends, or stops asking. */
  toggle(): void {
    if (this.step() !== null) {
      this.close();
    } else {
      this.close();
      this.step.set('from');
    }
  }

  /** A place of the track, as the points of each time it passes there. */
  touch(passages: readonly number[]): void {
    if (this.step() === 'from') {
      this.starts.set(passages);
      this.step.set('to');
      return;
    }
    const range = stretchBetween(this.along(), this.starts(), passages);
    this.samePlace.set(range === null);
    if (range) {
      this.step.set(null);
      this.range.set(range);
      this.fromMap = true;
      this.writing.set(true);
    }
  }

  /** From the elevation profile. */
  select(range: TrackRange | null): void {
    this.step.set(null);
    this.samePlace.set(false);
    this.fromMap &&= range !== null;
    this.range.set(range);
  }

  /** Leaves the form; what was selected on the profile stays selected. */
  cancel(): void {
    if (this.fromMap) {
      this.close();
    } else {
      this.writing.set(false);
    }
  }

  close(): void {
    this.select(null);
    this.writing.set(false);
  }
}
