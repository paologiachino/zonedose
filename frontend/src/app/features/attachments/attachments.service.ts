import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

const URL = '/api/attachments';

/** AttachmentStore and AttachmentRules in the backend. */
export const MAX_PHOTOS = 10;
export const MAX_POSTS = 10;
export const MAX_CAPTION = 200;
export const MAX_TITLE = 100;

/** An activity or one of the person's own points of interest. */
export interface AttachedTo {
  on: 'activity' | 'poi';
  id: number;
}

export interface Photo {
  id: number;
  caption: string | null;
}

/** A reference to a post or a reel of Instagram: only its address and a title. */
export interface Post {
  id: number;
  url: string;
  title: string;
}

export interface Attachments {
  photos: Photo[];
  posts: Post[];
}

/** Where the image of a photo is, whole or as a square for the grid. */
export function photoUrl(id: number, size: 'whole' | 'thumbnail'): string {
  return `${URL}/photos/${id}${size === 'thumbnail' ? '/thumbnail' : ''}`;
}

/** Photos and posts on the backend. */
@Injectable({ providedIn: 'root' })
export class AttachmentsService {
  private readonly http = inject(HttpClient);

  list({ on, id }: AttachedTo): Promise<Attachments> {
    return firstValueFrom(this.http.get<Attachments>(`${URL}/${on}/${id}`));
  }

  addPhoto({ on, id }: AttachedTo, photo: Blob): Promise<Photo> {
    return firstValueFrom(this.http.post<Photo>(`${URL}/${on}/${id}/photos`, photo));
  }

  addPost({ on, id }: AttachedTo, url: string, title: string): Promise<Post> {
    return firstValueFrom(this.http.post<Post>(`${URL}/${on}/${id}/posts`, { url, title }));
  }

  async setCaption(photoId: number, caption: string | null): Promise<void> {
    await firstValueFrom(this.http.put(`${URL}/photos/${photoId}`, { caption }));
  }

  removePhoto(photoId: number): Promise<void> {
    return this.remove(`${URL}/photos/${photoId}`);
  }

  removePost(postId: number): Promise<void> {
    return this.remove(`${URL}/posts/${postId}`);
  }

  /** One already gone (deleted in another window) is fine too. */
  private async remove(url: string): Promise<void> {
    try {
      await firstValueFrom(this.http.delete(url));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 404)) {
        throw error;
      }
    }
  }
}

export type AttachmentAction = 'photo' | 'post' | 'caption' | 'remove';

const NOT_DONE: Record<AttachmentAction, string> = {
  photo: 'La foto non è stata aggiunta',
  post: 'Il post non è stato aggiunto',
  caption: 'La didascalia non è stata salvata',
  remove: 'Non è stato eliminato',
};

/** What the page does not check before asking. */
const REFUSED: Partial<Record<AttachmentAction, string>> = {
  photo: 'forse hai già 300 foto in tutto, il massimo.',
  post: 'serve l’indirizzo di un post o di un reel, come instagram.com/p/… Quelli con /share/ non vanno bene: apri il post e copia il suo indirizzo.',
};

/** Why something could not be done with a photo or a post. */
export function describeAttachmentError(error: unknown, action: AttachmentAction): string {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  const why =
    (status === 422 && REFUSED[action]) ||
    (status === 404
      ? 'non esiste più. Ricarica la pagina.'
      : 'il server non risponde. Riprova tra poco.');
  return `${NOT_DONE[action]}: ${why}`;
}
