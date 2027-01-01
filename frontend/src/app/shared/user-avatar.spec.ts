import { TestBed } from '@angular/core/testing';

import { provideFakeSession, USERS } from '../../testing/fake-session';
import { User } from '../core/session/user';
import { UserAvatar } from './user-avatar';

function setup(user: User) {
  const [provider, session] = provideFakeSession(user);
  TestBed.configureTestingModule({ providers: [provider] });
  const fixture = TestBed.createComponent(UserAvatar);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const initial = () => el.querySelector('[data-testid=user-initial]')?.textContent?.trim();
  const image = () => el.querySelector('img');
  return { fixture, session, initial, image };
}

describe('UserAvatar', () => {
  it('shows the initial of the name, or of the address, without a photo', () => {
    const { fixture, session, initial, image } = setup(USERS.active);
    expect(initial()).toBe('A');
    expect(image()).toBeNull();

    session.user.set({ ...USERS.active, display_name: null, email: 'zoe@example.com' });
    fixture.detectChanges();
    expect(initial()).toBe('Z');
  });

  it('shows the photo, and the new one when it changes', () => {
    const { fixture, session, initial, image } = setup({ ...USERS.active, photo_version: 'v1' });
    expect(image()?.getAttribute('src')).toBe('/api/profile/photo?v=v1');
    expect(initial()).toBeUndefined();

    session.setPhotoVersion('v2');
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe('/api/profile/photo?v=v2');
  });

  it('falls back to the initial when the photo does not load, until a new one is saved', () => {
    const { fixture, session, initial, image } = setup({ ...USERS.active, photo_version: 'v1' });
    image()!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(initial()).toBe('A');

    session.setPhotoVersion('v2');
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe('/api/profile/photo?v=v2');
  });
});
