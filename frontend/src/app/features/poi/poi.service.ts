import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** What a point of interest is; OpenStreetMap has all but the first two. A home is never shared. */
export type PoiKind = 'destination' | 'home' | 'hut' | 'pass' | 'peak' | 'lake' | 'viewpoint';

/** One of the person's own: GET /api/poi. */
export interface Poi {
  id: number;
  name: string;
  kind: PoiKind;
  note: string | null;
  lon: number;
  lat: number;
  altitude_m: number | null;
  /** Like node/123, when it was saved from OpenStreetMap. */
  osm_ref: string | null;
  shared: boolean;
}

/** One that somebody else shares: GET /api/poi/shared. */
export interface SharedPoi extends Omit<Poi, 'note' | 'osm_ref' | 'shared'> {
  owner: string | null;
}

/** What POST /api/poi takes. */
export type PoiIn = Omit<Poi, 'id' | 'shared'>;

/** What PUT /api/poi/{id} takes: all of what can change. */
export type PoiChange = Pick<Poi, 'name' | 'kind' | 'note' | 'shared'>;

/** A place of OpenStreetMap, as GET /api/places lists it: reference, kind, name, longitude, latitude, altitude. */
export type OsmPlace = [string, PoiKind, string, number, number, number | null];

@Injectable({ providedIn: 'root' })
export class PoiService {
  private readonly http = inject(HttpClient);

  mine(): Promise<Poi[]> {
    return firstValueFrom(this.http.get<Poi[]>('/api/poi'));
  }

  shared(): Promise<SharedPoi[]> {
    return firstValueFrom(this.http.get<SharedPoi[]>('/api/poi/shared'));
  }

  /** All of them, wherever the map is; null where there is no copy of them (204). */
  async places(): Promise<OsmPlace[] | null> {
    const answer = await firstValueFrom(
      this.http.get<{ places: OsmPlace[] } | null>('/api/places'),
    );
    return answer?.places ?? null;
  }

  /** The one already there, when that place of OpenStreetMap was saved before. */
  add(poi: PoiIn): Promise<Poi> {
    return firstValueFrom(this.http.post<Poi>('/api/poi', poi));
  }

  change(id: number, { name, kind, note, shared }: PoiChange): Promise<Poi> {
    return firstValueFrom(this.http.put<Poi>(`/api/poi/${id}`, { name, kind, note, shared }));
  }

  async delete(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/poi/${id}`));
  }
}
