import { Component } from '@angular/core';

/**
 * "What's inside" illustration: one activity split into stacked isometric layers.
 * Decorative: the feature list next to it carries the meaning.
 *
 * Each layer is drawn in a 100x100 unit square and mapped onto a parallelogram by
 * matrix(1.7 -0.45 1.3 0.35 30 Y): (0,0)→(30,Y+45), (100,0)→(200,Y), (0,100)→(160,Y+80).
 * Strokes use non-scaling-stroke so the mapping does not distort line widths.
 */
@Component({
  selector: 'app-activity-layers',
  host: { 'aria-hidden': 'true', class: 'block' },
  template: `
    <svg viewBox="0 0 480 250" class="h-auto w-full" fill="none">
      <!-- Traccia GPS (bottom) -->
      <g transform="matrix(1.7 -0.45 1.3 0.35 30 160)">
        <rect
          width="100"
          height="100"
          rx="4"
          class="fill-white stroke-navy/15"
          vector-effect="non-scaling-stroke"
        />
        <path
          d="M10 80 Q35 10 55 50 T92 25"
          class="stroke-navy/50"
          stroke-width="2"
          stroke-dasharray="5 5"
          vector-effect="non-scaling-stroke"
        />
      </g>
      <!-- Potenza · cadenza -->
      <g transform="matrix(1.7 -0.45 1.3 0.35 30 115)">
        <rect
          width="100"
          height="100"
          rx="4"
          class="fill-pearl-deep stroke-navy/15"
          vector-effect="non-scaling-stroke"
        />
        <polyline
          points="5,70 18,60 30,64 42,40 55,46 68,30 80,50 95,38"
          class="stroke-navy"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </g>
      <!-- Zone -->
      <g transform="matrix(1.7 -0.45 1.3 0.35 30 70)">
        <rect
          width="100"
          height="100"
          rx="4"
          class="fill-white stroke-navy/15"
          vector-effect="non-scaling-stroke"
        />
        <rect x="8" y="67" width="14" height="25" class="fill-navy/25" />
        <rect x="26" y="47" width="14" height="45" class="fill-navy/45" />
        <rect x="44" y="12" width="14" height="80" class="fill-navy/70" />
        <rect x="62" y="37" width="14" height="55" class="fill-navy" />
        <rect x="80" y="72" width="14" height="20" class="fill-coral" />
      </g>
      <!-- Training Effect (top) -->
      <g transform="matrix(1.7 -0.45 1.3 0.35 30 25)">
        <rect width="100" height="100" rx="4" class="fill-navy" />
        <path
          d="M8 75 C30 20 50 90 70 40 S88 30 94 15"
          class="stroke-coral"
          stroke-width="3"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        />
      </g>
      <!-- Labels, from each layer's right corner -->
      <g class="fill-navy/80 stroke-navy/30 text-[13px] font-medium">
        <line x1="330" y1="60" x2="368" y2="60" />
        <text x="374" y="64" stroke="none">Training Effect</text>
        <line x1="330" y1="105" x2="368" y2="105" />
        <text x="374" y="109" stroke="none">Zone</text>
        <line x1="330" y1="150" x2="368" y2="150" />
        <text x="374" y="154" stroke="none">Potenza · cadenza</text>
        <line x1="330" y1="195" x2="368" y2="195" />
        <text x="374" y="199" stroke="none">Traccia GPS</text>
      </g>
    </svg>
  `,
})
export class ActivityLayers {}
