import { HttpErrorResponse } from '@angular/common/http';

import type { Sport } from '../garmin/garmin.service';
import {
  describeSegmentError,
  formatGap,
  formatGrade,
  formatPassSpeed,
  segmentSport,
  segmentTerrain,
  sortSegments,
  suggestedName,
} from './segments.format';

describe('segment formatting', () => {
  // The same cases as SegmentSportsTests in the backend
  it.each([
    ['cycling', 'road_biking', 'cycling'],
    ['cycling', 'gravel_cycling', 'cycling'],
    ['cycling', 'mountain_biking', 'cycling'],
    ['winter', 'cross_country_skiing_ws', 'cross_country_skiing'],
    ['winter', 'skate_skiing_ws', 'cross_country_skiing'],
    ['walking', 'hiking', 'hiking'],
    ['cycling', 'e_bike_fitness', null],
    ['cycling', 'e_bike_mountain', null],
    ['cycling', 'e_enduro_mtb', null],
    ['cycling', 'virtual_ride', null],
    ['cycling', 'indoor_cycling', null],
    ['walking', 'walking', null],
    ['running', 'running', null],
    ['running', 'cross_country_running', null],
    ['winter', 'resort_skiing_snowboarding_ws', null],
    ['other', null, null],
  ] as [Sport, string | null, string | null][])('%s %s has segments of %s', (sport, type, of) => {
    expect(segmentSport({ sport, type })).toBe(of);
  });

  it.each([
    // Proposals are what they were found as, whatever the rounding of their grade
    ['climb', 2.96, 'climb'],
    ['flat', 0.2, 'flat'],
    // One made by hand goes by its grade, with the limit its suggested name has
    ['custom', 3, 'climb'],
    ['custom', 2.9, 'flat'],
    ['custom', -2.9, 'flat'],
    ['custom', -3, 'descent'],
    ['custom', null, null],
  ] as const)('a %s segment at %s%% is of type %s', (kind, average_grade, terrain) => {
    expect(segmentTerrain({ kind, average_grade })).toBe(terrain);
  });

  it('sorts by passes and by length, both ways, and leaves the order it finds otherwise', () => {
    const all = [
      { id: 1, passes: 2, length_m: 900 },
      { id: 2, passes: 9, length_m: 400 },
      { id: 3, passes: 2, length_m: 5000 },
    ];
    const ids = (sort: Parameters<typeof sortSegments>[1]) =>
      sortSegments(all, sort).map((s) => s.id);
    expect(ids(null)).toEqual([1, 2, 3]);
    // Equal passes: as they were
    expect(ids('passes')).toEqual([2, 1, 3]);
    expect(ids('passes-asc')).toEqual([1, 3, 2]);
    expect(ids('length')).toEqual([3, 1, 2]);
    expect(ids('length-asc')).toEqual([2, 1, 3]);
  });

  it('writes grades and gaps', () => {
    expect(formatGrade(6.12)).toBe('6,1%');
    expect(formatGrade(-0.04)).toBe('0,0%');
    expect(formatGrade(null)).toBe('—');
    expect(formatGap(0)).toBe('—');
    expect(formatGap(16)).toBe('+0:16');
    expect(formatGap(3725)).toBe('+1:02:05');
  });

  it('writes the pace of a hike and the speed of the other sports', () => {
    expect(formatPassSpeed('hiking', 1)).toBe('16:40 /km');
    expect(formatPassSpeed('cycling', 5)).toBe('18,0 km/h');
    expect(formatPassSpeed('cross_country_skiing', 5)).toBe('18,0 km/h');
  });

  it.each([
    [3200, 6.1, 'Salita di 3,2 km al 6%'],
    [3200, 2.9, 'Tratto di 3,2 km'],
    [850, -5.4, 'Discesa di 850 m al 5%'],
    [5000, null, 'Tratto di 5 km'],
  ])('suggests a name for %d m at %s%%', (meters, grade, name) => {
    expect(suggestedName(meters, grade)).toBe(name);
  });

  it('calls a proposal what it was found as', () => {
    expect(suggestedName(4000, 0.2, 'flat')).toBe('Tratto in piano di 4 km');
    expect(suggestedName(900, 2.96, 'climb')).toBe('Salita di 900 m al 3%');
  });

  it.each([
    [404, 'load', 'Non è stato possibile caricare'],
    [404, 'create', 'non ha più un percorso'],
    [422, 'create', 'almeno 300 m'],
    [422, 'rename', 'da 1 a 100 caratteri'],
    [404, 'rename', 'non esiste più'],
    [500, 'delete', 'Non è stato possibile eliminare'],
    [404, 'confirm', 'non c’è più'],
    [422, 'confirm', 'da 1 a 100 caratteri'],
    [500, 'dismiss', 'Non è stato possibile'],
    [0, 'load', 'Il server non risponde'],
  ] as const)('explains a %d on %s', (status, action, text) => {
    expect(describeSegmentError(new HttpErrorResponse({ status }), action)).toContain(text);
  });
});
