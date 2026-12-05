import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { SessionService } from '../../core/session/session.service';

/** Home page: a greeting and the way to the activities and the Garmin connection. */
@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
})
export class Home {
  private readonly session = inject(SessionService);
  protected readonly firstName = computed(() => {
    const user = this.session.user();
    return user?.display_name?.split(' ')[0] ?? null;
  });
}
