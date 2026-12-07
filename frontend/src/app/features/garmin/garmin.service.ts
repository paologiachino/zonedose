import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** GET /api/garmin/key: whether a key is saved and how the last sync went. Never the key. */
export interface GarminKeyStatus {
  connected: boolean;
  created_at: string | null;
  updated_at: string | null;
  last_sync_at: string | null;
  last_sync_error: string | null;
  key_rejected: boolean;
}

/** POST /api/garmin/sync. */
export interface GarminSyncResult {
  fetched: number;
  added: number;
  tracks_added: number;
  synced_at: string;
}

/** One item of GET /api/garmin/activities. */
export interface GarminActivity {
  id: number;
  name: string | null;
  type: string | null;
  start_time: string;
  duration_s: number | null;
  distance_m: number | null;
  elevation_gain_m: number | null;
  average_hr: number | null;
  max_hr: number | null;
  calories: number | null;
  start_lat: number | null;
  start_lon: number | null;
  has_track: boolean;
}

/** GET /api/garmin/activities/{id}/track: arrays aligned point by point. */
export interface GarminTrack {
  activity_id: number;
  started_at: string;
  /** [longitude, latitude], as in GeoJSON. */
  coordinates: [number, number][];
  seconds: number[];
  altitude_m: (number | null)[];
  heart_rate: (number | null)[];
}

const BASE = '/api/garmin';

/** Calls to the Garmin API (src/Modules/Zonedose.Garmin/Controllers). */
@Injectable({ providedIn: 'root' })
export class GarminService {
  private readonly http = inject(HttpClient);

  keyStatus(): Promise<GarminKeyStatus> {
    return firstValueFrom(this.http.get<GarminKeyStatus>(`${BASE}/key`));
  }

  saveKey(apiKey: string): Promise<GarminKeyStatus> {
    return firstValueFrom(this.http.put<GarminKeyStatus>(`${BASE}/key`, { api_key: apiKey }));
  }

  deleteKey(): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${BASE}/key`));
  }

  sync(): Promise<GarminSyncResult> {
    return firstValueFrom(this.http.post<GarminSyncResult>(`${BASE}/sync`, null));
  }

  /** Newest first; `before` (a start_time) asks for the page after it. */
  activities(limit: number, before?: string): Promise<GarminActivity[]> {
    const params: Record<string, string> = { limit: String(limit) };
    if (before) {
      params['before'] = before;
    }
    return firstValueFrom(this.http.get<GarminActivity[]>(`${BASE}/activities`, { params }));
  }

  /** The track, or null when the activity has none. */
  async track(activityId: number): Promise<GarminTrack | null> {
    try {
      return await firstValueFrom(
        this.http.get<GarminTrack>(`${BASE}/activities/${activityId}/track`),
      );
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 404) {
        return null;
      }
      throw error;
    }
  }
}

/** What the person was doing when the backend refused, to word the message. */
export type GarminAction = 'save' | 'sync' | 'delete' | 'load';

/**
 * The backend's refusal as a sentence in Italian (the backend answers in
 * English for developers). Anything unexpected falls back to a generic message.
 */
export function describeGarminError(error: unknown, action: GarminAction): string {
  if (!(error instanceof HttpErrorResponse)) {
    return 'Operazione non riuscita. Riprova.';
  }
  const detail = typeof error.error?.detail === 'string' ? error.error.detail : '';
  switch (error.status) {
    case 422:
      return detail.startsWith('api_key must')
        ? 'Questa non sembra una chiave Garmin: copiala di nuovo da Garmin Connect, per intero.'
        : 'Garmin ha rifiutato la chiave: controlla di averla copiata per intero e che non sia scaduta o revocata.';
    case 409:
      return 'Garmin ha rifiutato la chiave salvata: probabilmente è scaduta o è stata revocata. Creane una nuova su Garmin Connect e salvala qui.';
    case 502:
      return action === 'save'
        ? 'Garmin non risponde, quindi non è stato possibile verificare la chiave: non è stata salvata. Riprova più tardi.'
        : 'Garmin non risponde in questo momento. Riprova più tardi.';
    case 404:
      return action === 'sync' ? 'Nessuna chiave Garmin salvata.' : 'Nessuna chiave da scollegare.';
    case 0:
      return 'Il server non risponde. Riprova tra poco.';
    default:
      return 'Operazione non riuscita. Riprova.';
  }
}
