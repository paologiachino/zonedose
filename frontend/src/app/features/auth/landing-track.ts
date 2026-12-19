import { Component } from '@angular/core';

/** Contour lines of the drawing, one every 40 units, from k = -2 to 4. */
const CONTOURS = [-2, -1, 0, 1, 2, 3, 4].map((k) => {
  const y = (base: number) => base - 40 * k;
  return `M-20 ${y(600)} C200 ${y(560)} 320 ${y(480)} 520 ${y(470)} S860 ${y(380)} 1000 ${y(300)} 1300 ${y(220)} 1460 ${y(240)}`;
});

/** The elevation profile, from the left edge to the right one, with the summit at (1060, 360). */
const PROFILE =
  'C120 690 200 660 300 650 S480 580 600 560 760 490 860 460 980 380 1060 360 1180 390 1260 420 1380 480 1460 500';

/**
 * Landing hero drawing: faint contour lines and a coral elevation profile with its
 * summit marked. Decorative, so hidden from screen readers; it fills its positioned
 * parent and stays behind the hero content.
 */
@Component({
  selector: 'app-landing-track',
  host: { 'aria-hidden': 'true', class: 'pointer-events-none absolute inset-0 -z-10' },
  template: `
    <svg viewBox="0 0 1440 760" preserveAspectRatio="xMidYMid slice" class="h-full w-full">
      <g fill="none" class="stroke-white/[0.07]" stroke-width="1.5">
        @for (d of contours; track d) {
          <path [attr.d]="d" />
        }
      </g>
      <path [attr.d]="'M-20 760 L-20 700 ' + profile + ' L1460 760 Z'" class="fill-coral/10" />
      <path
        [attr.d]="'M-20 700 ' + profile"
        fill="none"
        class="stroke-coral"
        stroke-width="4"
        stroke-linecap="round"
      />
      <circle cx="1060" cy="360" r="8" class="fill-coral" />
      <circle cx="1060" cy="360" r="18" fill="none" class="stroke-coral/40" stroke-width="2" />
    </svg>
  `,
})
export class LandingTrack {
  protected readonly contours = CONTOURS;
  protected readonly profile = PROFILE;
}
