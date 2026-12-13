import { Injectable } from '@angular/core';

import { Area } from './crop';

/** A photo the browser has opened. `url` lives until {@link PhotoFiles.close}. */
export interface OpenPhoto {
  url: string;
  width: number;
  height: number;
  image: HTMLImageElement;
}

/** Side of the square sent: twice what the server keeps, so its own reduction stays sharp. */
const SENT_SIDE = 1024;
const JPEG_QUALITY = 0.92;

/**
 * What needs a real browser: decoding a photo and cutting a square out of it.
 * The photo stays in the browser; only the square leaves it, as a new image
 * without the file's metadata.
 */
@Injectable({ providedIn: 'root' })
export class PhotoFiles {
  /** Opens a photo, upright as its file says. Fails if the browser cannot read it. */
  async open(file: Blob): Promise<OpenPhoto> {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
    return { url, width: image.naturalWidth, height: image.naturalHeight, image };
  }

  async crop(photo: OpenPhoto, { x, y, side }: Area): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SENT_SIDE;
    const context = canvas.getContext('2d')!;
    // JPEG has no transparency: without this a transparent photo turns black
    context.fillStyle = '#fff';
    context.fillRect(0, 0, SENT_SIDE, SENT_SIDE);
    context.imageSmoothingQuality = 'high';
    context.drawImage(photo.image, x, y, side, side, 0, 0, SENT_SIDE, SENT_SIDE);
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The photo could not be cropped'))),
        'image/jpeg',
        JPEG_QUALITY,
      ),
    );
  }

  close(photo: OpenPhoto): void {
    URL.revokeObjectURL(photo.url);
  }
}
