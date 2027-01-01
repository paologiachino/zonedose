import type { Provider } from '@angular/core';

import { Webcam, WebcamsService } from '../app/features/webcams/webcams.service';

/** A made-up webcam with a photo. */
export function webcam(changes: Partial<Webcam> = {}): Webcam {
  return {
    id: 'photo',
    name: 'Synthetic village',
    source: 'Synthetic photos',
    page_url: 'https://photos.test/',
    image_url: 'https://photos.test/1.jpg',
    embed_url: null,
    latitude: 45.61,
    longitude: 7.32,
    ...changes,
  };
}

/** The webcams of a page; without them, as where there is no weather service. */
export function fakeWebcams(list: () => Promise<Webcam[] | null> = async () => null): Provider {
  return { provide: WebcamsService, useValue: { list } };
}
