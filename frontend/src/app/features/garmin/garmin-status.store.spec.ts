import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { GarminStatusStore } from './garmin-status.store';
import { GarminKeyStatus, GarminService } from './garmin.service';

function status(overrides: Partial<GarminKeyStatus>): GarminKeyStatus {
  return {
    connected: true,
    created_at: null,
    updated_at: null,
    last_sync_at: null,
    last_sync_error: null,
    key_rejected: false,
    ...overrides,
  };
}

describe('GarminStatusStore', () => {
  let keyStatus: ReturnType<typeof vi.fn>;
  let store: GarminStatusStore;

  function create(): void {
    TestBed.configureTestingModule({
      providers: [{ provide: GarminService, useValue: { keyStatus } }],
    });
    store = TestBed.inject(GarminStatusStore);
  }

  beforeEach(() => {
    keyStatus = vi.fn();
  });

  it.each([
    [status({ connected: false }), 'disconnected'],
    [status({ last_sync_at: '2026-12-07T13:02:00Z' }), 'synced'],
    [status({ last_sync_error: 'boom' }), 'error'],
    [status({ key_rejected: true }), 'error'],
  ])('maps %o to %s', async (answer, expected) => {
    keyStatus.mockResolvedValue(answer);
    create();

    await store.load();

    expect(store.state()).toBe(expected);
  });

  it('is loading before the first answer', async () => {
    keyStatus.mockResolvedValue(status({}));
    create();

    const loading = store.load();
    expect(store.state()).toBe('loading');
    await loading;

    expect(store.state()).toBe('synced');
  });

  it('asks the backend once for load() and again for reload()', async () => {
    keyStatus.mockResolvedValue(status({}));
    create();

    await Promise.all([store.load(), store.load()]);
    await store.load();
    expect(keyStatus).toHaveBeenCalledTimes(1);

    await store.reload();
    expect(keyStatus).toHaveBeenCalledTimes(2);
  });

  it('is unavailable, not disconnected, when the request fails', async () => {
    keyStatus.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    create();

    await store.load();

    expect(store.state()).toBe('unavailable');
    expect(store.loaded()).toBe(true);
    expect(store.status()).toBeNull();
  });

  it('never lets an older answer overwrite a newer one', async () => {
    let resolveFirst!: (value: GarminKeyStatus) => void;
    keyStatus
      .mockReturnValueOnce(new Promise<GarminKeyStatus>((r) => (resolveFirst = r)))
      .mockResolvedValueOnce(status({ connected: false }));
    create();

    const first = store.reload();
    const second = store.reload();
    await second;
    resolveFirst(status({ last_sync_at: '2026-12-07T13:02:00Z' }));
    await first;

    expect(store.state()).toBe('disconnected');
  });
});
