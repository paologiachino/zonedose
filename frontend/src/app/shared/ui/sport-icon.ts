import { Component, computed, input } from '@angular/core';

import type { Sport } from '../../features/garmin/garmin.service';
import type { RouteSport } from '../../features/routes/routes.service';

const ring = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

const WHEELS = ring(6, 16.5, 3.5) + ring(18, 16.5, 3.5);
const FRAME = 'M6 16.5 9 10h6l3 6.500M9 10l3 6.500H6M12 16.500 15 10';
const BIKE = `${WHEELS}${FRAME}M7.300 8h3M9 10l-.6-2M15 10l-.8-2.500h2.800`;

const RUNNER = `${ring(15.5, 3.8, 1.8)}M13.500 7.500l-3 6 4 2.500-1 6M10.500 13.500 8.500 17H4M13.500 7.500H9L7 11M13.500 8l2.500 3.500h3.500`;
const CROSS_COUNTRY = `${ring(14, 3.8, 1.8)}M12.500 7.500l-2.500 6 3.500 2.500-.5 4.500M10 13.500l-3 7M12.500 8l4 3.500M17 10l3 9M2 21.500h18l2-1.500`;
// With a rucksack and a stick
const HIKER = `${ring(11, 3.8, 1.8)}M11.500 8 11 14l3 3 .5 5M11 14l-2.500 8M11.500 8.500l3 3h3M8.500 8h-1a1 1 0 0 0-1 1v4H9M17.500 9.500V22`;

/** Of the types of an activity or a route, by Garmin's keys: those unlike the rest of their sport. */
const TYPES: Record<string, string> = {
  // Its rider, bent over the bars
  road_biking: `${WHEELS}${FRAME}${ring(17, 4, 1.7)}M9 10c0-3 2.500-4.500 5-3.500l2.500 3.500`,
  // Stones under the wheels
  gravel_cycling: `${BIKE}M3 22.500h.01M7.500 22.500h.01M12 22.500h.01M16.500 22.500h.01M21 22.500h.01`,
  // Peaks behind it
  mountain_biking: `${BIKE}M3 5.500l4-4 3.500 3.500 2.500-2.500 4 3`,
  e_bike_fitness: `${BIKE}M13 .8l-2.400 3.200h3L11.500 7.200`,
  walking: `${ring(12, 3.8, 1.8)}M12 8v6l3 3.500.5 4.500M12 14l-3.500 8M12 8.500 8.500 11v3M12 8.500l3.500 3 2 .5`,
  street_running: RUNNER,
  // A shoe with studs
  trail_running:
    'M3 7v9.500h18V15c0-2-2-2.800-4.500-3.300L11.500 7.500 9.500 9.500C7.500 10.300 5 9 3 7zM12.500 9.800 11 11.600M15 11.300l-1.500 1.800M5 17v2.500M9 17v2.500M13 17v2.500M17 17v2.500',
  snow_shoe:
    'M12 2c3.500 0 5 3 5 7s-2 8-3.500 13h-3C9 17 7 13 7 9s1.500-7 5-7zM7.400 7h9.200M7.200 11h9.600M8.600 15h6.800M12 2v20',
  cross_country_skiing: CROSS_COUNTRY,
  // Skis side by side, and open to skate
  cross_country_classic_skiing: 'M7.500 22V5L9 2l1.500 3v17zM13.500 22V5L15 2l1.500 3v17z',
  skate_skiing: 'M10 22 3.500 5 4 2l2.500 1.800L12.500 20M14 22l6.500-17-.5-3-2.500 1.800L15 11',
  // Up a slope
  backcountry_skiing: `${ring(12.5, 3.2, 1.7)}M11.500 6.500 9.500 11.500l3.500 1.500.5 2M9.500 11.500 7.500 18M11.500 7l3.500 2.500M15.500 7.500l2 6M2 22.500 21.500 11.500V9.500`,
};

/** The same drawing for the types that are nearly the same. */
const LIKE: Record<string, string> = {
  casual_walking: 'walking',
  speed_walking: 'walking',
  indoor_walking: 'walking',
  downhill_biking: 'mountain_biking',
  enduro_mtb: 'mountain_biking',
  e_enduro_mtb: 'e_bike_fitness',
  e_bike_mountain: 'e_bike_fitness',
  backcountry_skiing_snowboarding: 'backcountry_skiing',
};

/** Of the sports themselves: the categories of the activities, and those of routes and segments. */
const SPORTS: Record<Sport | RouteSport, string> = {
  running: RUNNER,
  // With drop bars
  cycling: `${WHEELS}${FRAME}M7.300 8h3M9 10l-.6-2M15 10l-.8-2.500h2.600c1.900 0 1.900 2.600 0 2.600`,
  walking: HIKER,
  hiking: HIKER,
  swimming:
    'M15.6 8.5a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0M3 14.500 9.500 10.500 7 7.500l5-2.500 3.500 7M2 18c1.700-1.500 3.300-1.500 5 0s3.300 1.500 5 0 3.300-1.500 5 0 3.300 1.500 5 0M2 21.800c1.700-1.500 3.300-1.500 5 0s3.300 1.500 5 0 3.300-1.500 5 0 3.300 1.500 5 0',
  // A dumbbell
  fitness: 'M7 6v12M4 8.500v7M17 6v12M20 8.500v7M7 12h10M1.800 12H4M20 12h2.200',
  water:
    'M11.500 2.500v13M11.500 2.500c4.500 2.500 7 7 7.500 11h-7.500M11.500 6 6 13.500h5.500M3 16.500h18l-2.500 4.500h-13z',
  // A snowflake
  winter:
    'M12 12L12 2M9.4 3.6L12 6.2L14.6 3.6M12 12L20.66 7M17.97 5.55L17.02 9.1L20.57 10.05M12 12L20.66 17M20.57 13.95L17.02 14.9L17.97 18.45M12 12L12 22M14.6 20.4L12 17.8L9.4 20.4M12 12L3.34 17M6.03 18.45L6.98 14.9L3.43 13.95M12 12L3.34 7M3.43 10.05L6.98 9.1L6.03 5.55',
  cross_country_skiing: CROSS_COUNTRY,
  // A stopwatch
  other: `${ring(12, 14, 7.8)}M12 14V9.800M9.500 2h5M12 2v4.200M18.300 7.200l1.500-1.500`,
};

/** The drawing of a type, or of its sport when it has none of its own. */
export function sportPath(sport: Sport | RouteSport, type: string | null = null): string {
  // As Garmin names them, without what it adds to the newer ones
  const key = type?.replace(/_(ws|v\d+)$/, '') ?? '';
  return TYPES[LIKE[key] ?? key] ?? SPORTS[sport];
}

/** The sign of a sport, always next to its name. */
@Component({
  selector: 'app-sport-icon',
  host: { class: 'block h-6 w-6 shrink-0', 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 24 24" class="h-full w-full overflow-visible" fill="none">
      <path
        [attr.d]="path()"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  `,
})
export class SportIcon {
  readonly sport = input.required<Sport | RouteSport>();
  readonly type = input<string | null>(null);
  protected readonly path = computed(() => sportPath(this.sport(), this.type()));
}
