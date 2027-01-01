import { computed, inject, Injectable, signal } from '@angular/core';

import { AttachedTo, Attachments, AttachmentsService } from './attachments.service';

const NONE: Attachments = { photos: [], posts: [] };

/**
 * The photos and posts of what a page shows. The page provides one, so its parts agree and nothing
 * is asked again when the layout changes.
 */
@Injectable()
export class AttachmentsStore {
  private readonly api = inject(AttachmentsService);

  private readonly shownNow = signal<AttachedTo | null>(null);
  /** What they are on; another object each time something is shown. */
  readonly target = this.shownNow.asReadonly();
  private readonly all = signal(NONE);

  readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly photos = computed(() => this.all().photos);
  readonly posts = computed(() => this.all().posts);
  readonly count = computed(() => this.photos().length + this.posts().length);

  /** Reads those of an activity or of a point; null for none. */
  async show(target: AttachedTo | null): Promise<void> {
    this.shownNow.set(target);
    this.all.set(NONE);
    this.state.set('loading');
    if (target) {
      try {
        const all = await this.api.list(target);
        this.update(target, () => all);
        this.finish(target, 'ready');
      } catch {
        this.finish(target, 'failed');
      }
    }
  }

  reload(): Promise<void> {
    return this.show(this.target());
  }

  async addPhoto(photo: Blob): Promise<void> {
    const target = this.shown();
    const added = await this.api.addPhoto(target, photo);
    this.update(target, (all) => ({ ...all, photos: [...all.photos, added] }));
  }

  async addPost(url: string, title: string): Promise<void> {
    const target = this.shown();
    const added = await this.api.addPost(target, url, title);
    this.update(target, (all) => ({ ...all, posts: [...all.posts, added] }));
  }

  async setCaption(id: number, caption: string | null): Promise<void> {
    const target = this.shown();
    await this.api.setCaption(id, caption);
    this.update(target, (all) => ({
      ...all,
      photos: all.photos.map((p) => (p.id === id ? { ...p, caption } : p)),
    }));
  }

  async removePhoto(id: number): Promise<void> {
    const target = this.shown();
    await this.api.removePhoto(id);
    this.update(target, (all) => ({ ...all, photos: all.photos.filter((p) => p.id !== id) }));
  }

  async removePost(id: number): Promise<void> {
    const target = this.shown();
    await this.api.removePost(id);
    this.update(target, (all) => ({ ...all, posts: all.posts.filter((p) => p.id !== id) }));
  }

  private shown(): AttachedTo {
    const target = this.target();
    if (!target) {
      throw new Error('Nothing is shown');
    }
    return target;
  }

  /** An answer that comes when the page already shows something else changes nothing. */
  private update(target: AttachedTo, change: (all: Attachments) => Attachments): void {
    if (this.target() === target) {
      this.all.update(change);
    }
  }

  private finish(target: AttachedTo, state: 'ready' | 'failed'): void {
    if (this.target() === target) {
      this.state.set(state);
    }
  }
}
