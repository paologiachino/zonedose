import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';

import { SessionService } from '../../core/session/session.service';
import { AccountStatus } from './account-status';

describe('AccountStatus', () => {
  async function render(status: string): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { data: { status } } } },
        {
          provide: SessionService,
          useValue: { user: signal({ email: 'test@example.test' }), logout: vi.fn() },
        },
      ],
    });
    const fixture = TestBed.createComponent(AccountStatus);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it.each([
    ['pending', 'Account in attesa di approvazione'],
    ['disabled', 'Account disattivato'],
  ])(
    'shows the %s message with logo and footer, without the approval note',
    async (status, title) => {
      const el = await render(status);
      expect(el.querySelector('h1')?.textContent).toContain(title);
      expect(el.querySelector('app-logo')).not.toBeNull();
      expect(el.querySelector('app-site-footer')?.textContent).not.toContain(
        'Accesso su approvazione',
      );
      expect(el.querySelector('app-logout-button')).not.toBeNull();
    },
  );

  it('shows the signed-in email', async () => {
    expect((await render('pending')).textContent).toContain('test@example.test');
  });
});
