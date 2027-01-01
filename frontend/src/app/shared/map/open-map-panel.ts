import { Injectable, signal } from '@angular/core';

/** Which panel of the buttons of a map is open: one, as they open in the same place. */
@Injectable()
export class OpenMapPanel {
  readonly open = signal<'style' | 'layers' | null>(null);

  toggle(panel: 'style' | 'layers'): void {
    this.open.update((open) => (open === panel ? null : panel));
  }
}

/** A square button in the column, as large as those of the zoom. */
export const MAP_BUTTON =
  'flex h-9 w-9 cursor-pointer items-center justify-center rounded shadow-[0_0_0_2px_rgb(0_0_0/10%)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral';
/** What it opens: beside the zoom, so that also a low map has room for it. */
export const MAP_PANEL =
  'absolute top-0 right-full z-4 mr-2 overflow-y-auto rounded-xl bg-white p-2 text-sm text-navy shadow-lg';
/**
 * A line of text beside the zoom, where the maps leave room above what they show; lower on one that
 * has buttons there, which says so with --notice-top. Touches go through it.
 */
export const MAP_NOTICE =
  '!pointer-events-none absolute top-(--notice-top,0px) right-full mr-2 w-max max-w-60 rounded-lg bg-white px-3 py-1.5 text-sm text-navy shadow empty:hidden';
