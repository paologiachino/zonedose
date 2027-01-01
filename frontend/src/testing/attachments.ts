import type { Provider } from '@angular/core';

import { Attachments, AttachmentsService } from '../app/features/attachments/attachments.service';

/** Stands in for the photos and posts on the backend: none, unless told. */
export function fakeAttachments(
  list: () => Promise<Attachments> = async () => ({ photos: [], posts: [] }),
): Provider {
  return { provide: AttachmentsService, useValue: { list } satisfies Partial<AttachmentsService> };
}
