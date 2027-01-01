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
/** Longest side of a photo that is not cropped: AttachmentsController in the backend. */
const REDUCED_SIDE = 1600;
/** ProfilePhotoImage.MaxBytes in the backend. */
const MAX_SENT_BYTES = 2 * 1024 * 1024;

/** What the server accepts too. Never SVG, which is a document and not a photo. */
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MEGABYTES = 20;

/** For an `<input type="file">`. */
export const PHOTO_TYPES = TYPES.join(',');

/** Why a file cannot be a photo, before opening it; null if it can. */
export function refusePhoto(file: File): string | null {
  if (!TYPES.includes(file.type)) {
    return 'Scegli una foto JPEG, PNG o WebP.';
  }
  return file.size > MAX_MEGABYTES * 1024 * 1024
    ? `La foto è troppo grande: al massimo ${MAX_MEGABYTES} MB.`
    : null;
}

/** A part of a photo as a new JPEG: nothing of the file's metadata is in it. */
function draw(
  photo: OpenPhoto,
  part: [x: number, y: number, width: number, height: number],
  width: number,
  height: number,
  quality: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  // JPEG has no transparency: without this a transparent photo turns black
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo.image, ...part, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The photo could not be drawn'))),
      'image/jpeg',
      quality,
    ),
  );
}

/**
 * What needs a real browser: decoding a photo, and cutting a square out of it or
 * making it smaller. The file stays in the browser; only the result leaves it, as a new
 * image without the file's metadata.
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

  crop(photo: OpenPhoto, { x, y, side }: Area): Promise<Blob> {
    return draw(photo, [x, y, side, side], SENT_SIDE, SENT_SIDE, JPEG_QUALITY);
  }

  /** The whole photo, at most as large as the server keeps it. A small one is not made larger. */
  async reduce(photo: OpenPhoto): Promise<Blob> {
    const scale = Math.min(1, REDUCED_SIDE / Math.max(photo.width, photo.height));
    const size = (side: number) => Math.max(1, Math.round(side * scale));
    const at = (quality: number) =>
      draw(
        photo,
        [0, 0, photo.width, photo.height],
        size(photo.width),
        size(photo.height),
        quality,
      );
    const reduced = await at(JPEG_QUALITY);
    // Leaves and gravel hardly compress
    return reduced.size <= MAX_SENT_BYTES ? reduced : at(0.75);
  }

  close(photo: OpenPhoto): void {
    URL.revokeObjectURL(photo.url);
  }
}
