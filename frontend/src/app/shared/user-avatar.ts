import { Component, computed, inject, signal } from '@angular/core';

import { SessionService } from '../core/session/session.service';

/**
 * The signed-in person's photo in a circle, or their initial without one. Size
 * and text size come from the host's classes. Always next to the name, so a
 * screen reader skips it.
 */
@Component({
  selector: 'app-user-avatar',
  host: {
    class:
      'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-coral font-semibold text-navy',
    'aria-hidden': 'true',
  },
  template: `
    @if (photo(); as src) {
      <img [src]="src" alt="" class="h-full w-full object-cover" (error)="failed.set(src)" />
    } @else {
      <span data-testid="user-initial">{{ initial() }}</span>
    }
  `,
})
export class UserAvatar {
  private readonly user = inject(SessionService).user;
  /** The address that did not load: a new photo has another one. */
  protected readonly failed = signal<string | null>(null);

  /** The version in the address makes the browser ask again when the photo changes. */
  protected readonly photo = computed(() => {
    const version = this.user()?.photo_version;
    const src = version ? `/api/profile/photo?v=${version}` : null;
    return src === this.failed() ? null : src;
  });

  protected readonly initial = computed(() => {
    const user = this.user();
    return (user?.display_name || user?.email || '?').charAt(0).toUpperCase();
  });
}
