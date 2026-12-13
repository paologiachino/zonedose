import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

const PHOTO_URL = '/api/profile/photo';

/** The signed-in person's photo on the backend. */
@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);

  /** The photo of the person's Google account. Reading it saves nothing. */
  googlePhoto(): Promise<Blob> {
    return firstValueFrom(this.http.get(`${PHOTO_URL}/google`, { responseType: 'blob' }));
  }

  /** Saves a photo and returns its version. */
  async save(photo: Blob): Promise<string> {
    const saved = await firstValueFrom(this.http.put<{ version: string }>(PHOTO_URL, photo));
    return saved.version;
  }

  /** Deletes the photo; one already gone (removed in another window) is fine too. */
  async remove(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete(PHOTO_URL));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 404)) {
        throw error;
      }
    }
  }
}

export type PhotoAction = 'google' | 'save' | 'remove';

const FAILED: Record<PhotoAction, string> = {
  google: 'Non riesco a leggere la foto di Google. Riprova.',
  save: 'La foto non è stata salvata. Riprova.',
  remove: 'La foto non è stata rimossa. Riprova.',
};

export function describePhotoError(error: unknown, action: PhotoAction): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'Il server non risponde. Riprova tra poco.';
    }
    if (action === 'google' && error.status === 404) {
      return 'Non ho una foto di Google per questo accesso. Esci e rientra con Google, poi riprova.';
    }
    if (action === 'google' && error.status === 502) {
      return 'Google non risponde in questo momento. Riprova più tardi.';
    }
  }
  return FAILED[action];
}
