import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { GarminKey } from '../garmin/garmin-key';
import { Profile } from './profile';
import { ProfilePhoto } from './profile-photo';

@Component({ selector: 'app-profile-photo', template: '' })
class StubPhoto {}

@Component({ selector: 'app-garmin-key', template: '' })
class StubKey {}

describe('Profile', () => {
  it('lays the profile out in cards up to 760 px', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    TestBed.overrideComponent(Profile, {
      remove: { imports: [GarminKey, ProfilePhoto] },
      add: { imports: [StubKey, StubPhoto] },
    });
    const fixture = TestBed.createComponent(Profile);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const main = el.querySelector('main')!;
    expect(main.classList).toContain('max-w-[760px]');
    expect(main.classList).toContain('px-3.5');
    expect(el.querySelector('h1')?.textContent).toContain('Profilo');
    expect(el.querySelector('app-profile-photo')).not.toBeNull();
    expect(el.querySelector('app-garmin-key')).not.toBeNull();
  });
});
