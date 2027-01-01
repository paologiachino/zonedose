import { Location } from '@angular/common';
import { effect, inject, Injectable, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';

/**
 * Whether a page shows its map as large as the window. It is in the address (`?view=map`), so Back
 * closes it and the page keeps what it has loaded. A page with such a map provides one.
 */
@Injectable()
export class FullMapView {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  readonly full = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('view') === 'map')),
    { requireSync: true },
  );
  /** Opened from its page, which is then the one before in the history. */
  private opened = false;
  private turned = false;

  constructor() {
    let last = untracked(this.full);
    effect(() => {
      const full = this.full();
      if (full !== last) {
        last = full;
        this.turned = true;
        this.opened &&= full;
      }
    });
  }

  toggle(): void {
    if (!this.full()) {
      this.opened = true;
      void this.go('map');
    } else if (this.opened) {
      this.location.back();
    } else {
      // From a link or a reload: there may be no page before it
      void this.go(null);
    }
  }

  /** Whether the map now in the page took the place of the other; true once for each change. */
  arrived(): boolean {
    const { turned } = this;
    this.turned = false;
    return turned;
  }

  private go(view: 'map' | null): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view },
      queryParamsHandling: 'merge',
      replaceUrl: view === null,
    });
  }
}
