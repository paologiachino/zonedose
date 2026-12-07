import { TestBed } from '@angular/core/testing';

import { PendingUsersStore } from './pending-users.store';
import { AdminUser, AdminUsersService } from './admin-users.service';

function pendingUser(id: string): AdminUser {
  return {
    id,
    email: `${id}@example.com`,
    display_name: null,
    status: 'pending',
    role: 'user',
    created_at: '2026-12-07T10:00:00Z',
    last_login_at: null,
    approved_at: null,
    approved_by: null,
  };
}

describe('PendingUsersStore', () => {
  let list: ReturnType<typeof vi.fn>;
  let store: PendingUsersStore;

  function create(): void {
    TestBed.configureTestingModule({
      providers: [{ provide: AdminUsersService, useValue: { list } }],
    });
    store = TestBed.inject(PendingUsersStore);
  }

  beforeEach(() => {
    list = vi.fn();
  });

  it('counts pending users', async () => {
    list.mockResolvedValue([pendingUser('a'), pendingUser('b')]);
    create();

    await store.refresh();

    expect(list).toHaveBeenCalledWith('pending');
    expect(store.count()).toBe(2);
  });

  it('hides the count on error', async () => {
    list.mockRejectedValue(new Error('offline'));
    create();

    await store.refresh();

    expect(store.count()).toBeNull();
  });
});
