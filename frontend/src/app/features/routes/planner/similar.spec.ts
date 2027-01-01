import { TestBed } from '@angular/core/testing';

import { GarminService } from '../../garmin/garmin.service';
import { SegmentsService } from '../../segments/segments.service';
import { RoutesService } from '../routes.service';
import { plannedRouteDetail } from '../../../../testing/routes';
import { MAX_ROUTE_NAME } from '../routes.format';
import { routeSportOf, similarName, SimilarTours, tourPoints } from './similar';

type Line = [number, number][];

/** From one place to the next, with places in between. */
function through(corners: Line, steps = 50): Line {
  return corners.flatMap((c, i): Line => {
    const next = corners[i + 1];
    return next
      ? Array.from({ length: steps }, (_, n) => [
          c[0] + ((next[0] - c[0]) * n) / steps,
          c[1] + ((next[1] - c[1]) * n) / steps,
        ])
      : [c];
  });
}

describe('tourPoints', () => {
  it('has the ends of a straight line, and the bends of another', () => {
    const straight = through([
      [7.3, 45.7],
      [7.32, 45.7],
    ]);
    expect(tourPoints(straight)).toEqual([0, 50]);
    const bent = through([
      [7.3, 45.7],
      [7.32, 45.7],
      [7.32, 45.72],
    ]);
    expect(tourPoints(bent)).toEqual([0, 50, 100]);
  });

  it('keeps the shape of a loop and of a way there and back', () => {
    const loop = through([
      [7.3, 45.7],
      [7.32, 45.7],
      [7.32, 45.72],
      [7.3, 45.72],
      [7.3, 45.7],
    ]);
    expect(tourPoints(loop)).toEqual([0, 50, 100, 150, 200]);
    const back = through([
      [7.3, 45.7],
      [7.34, 45.7],
      [7.3, 45.7],
    ]);
    expect(tourPoints(back)).toEqual([0, 50, 100]);
  });

  it('is never more than a list can show, however winding the line', () => {
    const winding = through(
      Array.from({ length: 300 }, (_, i): [number, number] => [7 + i * 0.01, 45 + (i % 2) * 0.01]),
      5,
    );
    expect(tourPoints(winding).length).toBe(20);
  });

  it('has no leg too long to be worked out again', () => {
    const long = through(
      [
        [7, 45.7],
        [10, 45.7],
      ],
      1000,
    );
    const at = tourPoints(long);
    // 233 km
    expect(at.length).toBeGreaterThan(4);
    expect([at[0], at.at(-1)]).toEqual([0, 1000]);
  });

  it('never has two different ways between the same two places', () => {
    const square: Line = [
      [7.3, 45.7],
      [7.32, 45.7],
      [7.32, 45.72],
      [7.3, 45.72],
    ];
    const laps = through([...square, ...square, ...square, ...square, square[0]], 4);
    const at = tourPoints(laps);
    const ways = new Map<string, string>();
    at.slice(1).forEach((to, i) => {
      const ends = `${laps[at[i]]} ${laps[to]}`;
      const way = laps.slice(at[i], to + 1).join(' ');
      expect(ways.get(ends) ?? way).toBe(way);
      ways.set(ends, way);
    });
  });

  it('is nothing without a line', () => {
    expect(tourPoints([])).toEqual([]);
    expect(tourPoints([[7.3, 45.7]])).toEqual([]);
  });
});

describe('routeSportOf', () => {
  it.each([
    ['cycling', 'road_biking', 'cycling', 'road_biking'],
    ['cycling', 'downhill_biking', 'cycling', 'mountain_biking'],
    ['cycling', 'cycling', 'cycling', null],
    ['running', 'trail_running', 'other', 'trail_running'],
    ['running', 'running', 'other', 'street_running'],
    ['walking', 'hiking', 'hiking', null],
    ['walking', 'casual_walking', 'other', 'walking'],
    ['winter', 'skate_skiing_ws', 'cross_country_skiing', 'skate_skiing'],
    ['winter', 'cross_country_skiing_ws', 'cross_country_skiing', null],
    ['winter', 'backcountry_skiing_snowboarding_ws', 'other', 'backcountry_skiing'],
    ['winter', 'snow_shoe_ws', 'other', 'snow_shoe'],
    ['winter', 'resort_skiing', 'other', null],
    ['other', null, 'other', null],
  ] as const)('%s, %s is %s, %s', (sport, type, routeSport, routeType) => {
    expect(routeSportOf(sport, type)).toEqual({ sport: routeSport, type: routeType });
  });
});

it('says in the name that it is another one, within the limit', () => {
  expect(similarName('Giro del lago')).toBe('Giro del lago (simile)');
  const long = similarName('x'.repeat(MAX_ROUTE_NAME));
  expect(long).toHaveLength(MAX_ROUTE_NAME);
  expect(long.endsWith(' (simile)')).toBe(true);
});

describe('SimilarTours', () => {
  const line: Line = [
    [7.3, 45.7],
    [7.31, 45.71],
  ];
  let tours: SimilarTours;
  let route = plannedRouteDetail();
  let track: object | null;

  beforeEach(() => {
    track = { coordinates: line, altitude_m: [600, null] };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: GarminService,
          useValue: {
            activity: async () => ({
              activity: { name: null, sport: 'running', type: 'trail_running' },
            }),
            track: async () => track,
          },
        },
        {
          provide: SegmentsService,
          useValue: {
            get: async (id: number) =>
              id === 3
                ? { name: 'Salita', sport: 'hiking', coordinates: line, altitude_m: [600, 700] }
                : null,
          },
        },
        { provide: RoutesService, useValue: { get: async () => route } },
      ],
    });
    tours = TestBed.inject(SimilarTours);
  });

  it('takes the line of an activity, of a segment and of an imported route', async () => {
    expect(await tours.load({ kind: 'activity', id: 5 })).toMatchObject({
      name: 'Attività (simile)',
      sport: 'other',
      type: 'trail_running',
      coordinates: line,
      altitude_m: [600, null],
      drawing: [
        { lon: 7.3, lat: 45.7, straight: false, at: 0 },
        { lon: 7.31, lat: 45.71, straight: false, at: 1 },
      ],
    });
    expect(await tours.load({ kind: 'segment', id: 3 })).toMatchObject({
      name: 'Salita (simile)',
      sport: 'hiking',
      type: null,
    });
    route = plannedRouteDetail({ drawing: null, coordinates: line, altitude_m: [null, null] });
    expect((await tours.load({ kind: 'route', id: 7 }))?.drawing).toHaveLength(2);
  });

  it('keeps the points of a drawn route', async () => {
    const drawing = [
      { lon: 7.3, lat: 45.7, straight: false, at: 0, name: 'Colle' },
      { lon: 7.31, lat: 45.71, straight: true, at: 1 },
    ];
    route = plannedRouteDetail({ drawing, coordinates: line, altitude_m: [null, null] });
    expect((await tours.load({ kind: 'route', id: 7 }))?.drawing).toEqual(drawing);
  });

  it('is null when there is no line to start from', async () => {
    track = null;
    expect(await tours.load({ kind: 'activity', id: 5 })).toBeNull();
    expect(await tours.load({ kind: 'segment', id: 4 })).toBeNull();
  });
});
