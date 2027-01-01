import { Component } from '@angular/core';

import { PageHeader } from '../../shared/page-header';
import { GarminKey } from '../garmin/garmin-key';
import { ProfilePhoto } from './profile-photo';

/** What belongs to the person: their photo, the Garmin connection, what they share. */
@Component({
  selector: 'app-profile',
  imports: [GarminKey, PageHeader, ProfilePhoto],
  template: `
    <main class="mx-auto flex max-w-[760px] flex-col gap-6 px-3.5 py-6 sm:px-6 md:px-10">
      <app-page-header [trail]="['Account', 'Profilo']" heading="Profilo" />
      <app-profile-photo />
      <app-garmin-key />
    </main>
  `,
})
export class Profile {}
