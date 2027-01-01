import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/** One item of GET /api/routes/webcams: of someone else, whose page holds the picture. */
export interface Webcam {
  id: string;
  name: string;
  /** Who publishes it, to be named beside the picture. */
  source: string;
  page_url: string;
  /** The last photo; null when there is a view instead. */
  image_url: string | null;
  /** What the source offers for an iframe. */
  embed_url: string | null;
  latitude: number;
  longitude: number;
}

/** The webcams that the weather service lists. */
@Injectable({ providedIn: 'root' })
export class WebcamsService {
  private readonly http = inject(HttpClient);

  /** All of them; null where there is no weather service. */
  async list(): Promise<Webcam[] | null> {
    const answer = await firstValueFrom(
      this.http.get<{ webcams: Webcam[] } | null>('/api/routes/webcams'),
    );
    return answer && answer.webcams;
  }
}
