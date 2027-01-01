import { Component, computed, inject, input, signal } from '@angular/core';

import { Confirm } from '../../core/confirm';
import { button } from '../../shared/ui/ui-classes';
import { OpenPhoto, PHOTO_TYPES, PhotoFiles, refusePhoto } from '../profile/photo-files';
import {
  describeAttachmentError,
  MAX_PHOTOS,
  MAX_POSTS,
  photoUrl,
  Post,
} from './attachments.service';
import { AttachmentsStore } from './attachments.store';
import { PhotoViewer } from './photo-viewer';
import { PostForm } from './post-form';

/**
 * "Foto e post" of an activity or of a point of interest, of the AttachmentsStore of the page: a
 * grid of photos that open large, and the references to Instagram, which open there. Nothing is
 * loaded from Instagram before.
 */
@Component({
  selector: 'app-photos-and-posts',
  imports: [PhotoViewer, PostForm],
  host: { class: 'flex flex-col gap-3' },
  template: `
    @if (!readonly()) {
      <p class="text-sm text-muted">Li vedi solo tu.</p>
    }
    @if (store.state() === 'loading') {
      <p class="text-sm text-muted">Caricamento…</p>
    } @else if (store.state() === 'failed') {
      <p role="alert" class="text-sm text-danger">
        Non è stato possibile caricare foto e post.
        <button type="button" class="font-bold underline" (click)="store.reload()">Riprova</button>
      </p>
    } @else {
      @if (store.photos().length > 0) {
        <ul [class]="'grid gap-2 ' + columns()">
          @for (photo of store.photos(); track photo.id; let i = $index) {
            <li>
              <button
                type="button"
                class="block aspect-square w-full cursor-pointer overflow-hidden rounded-xl bg-pearl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
                [attr.aria-label]="
                  'Apri la foto ' + (i + 1) + (photo.caption ? ': ' + photo.caption : '')
                "
                (click)="opened.set(i)"
              >
                <img
                  alt=""
                  loading="lazy"
                  class="h-full w-full object-cover"
                  [src]="thumbnail(photo.id)"
                />
              </button>
            </li>
          }
        </ul>
      }
      @if (store.posts().length > 0) {
        <ul class="flex flex-col gap-2">
          @for (post of store.posts(); track post.id) {
            <li class="flex items-center gap-1 rounded-xl border border-hairline bg-white">
              <a
                target="_blank"
                rel="noopener noreferrer"
                class="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-pearl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
                [href]="post.url"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  class="h-5 w-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                >
                  <rect x="2.5" y="2.5" width="15" height="15" rx="4.5" />
                  <circle cx="10" cy="10" r="3.6" />
                  <path d="M14.3 5.7h.01" stroke-width="2.2" stroke-linecap="round" />
                </svg>
                <span class="min-w-0">
                  <span class="block font-bold wrap-break-word">{{ post.title }}</span>
                  <span class="block text-sm text-muted">Apri su Instagram</span>
                </span>
              </a>
              @if (!readonly()) {
                <button
                  type="button"
                  title="Elimina"
                  class="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted hover:text-danger focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
                  [attr.aria-label]="'Elimina il post «' + post.title + '»'"
                  (click)="removePost(post)"
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
                    <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" />
                  </svg>
                </button>
              }
            </li>
          }
        </ul>
      }
      @if (!readonly()) {
        @if (error(); as message) {
          <p role="alert" class="text-sm text-danger">{{ message }}</p>
        }
        @if (adding()) {
          <app-post-form (closed)="adding.set(false)" />
        }
        <div class="flex flex-wrap items-center gap-2">
          @if (room() > 0) {
            <button
              type="button"
              [class]="secondary"
              [disabled]="progress() !== null"
              (click)="picker.click()"
            >
              Aggiungi foto
            </button>
          }
          @if (!adding() && store.posts().length < maxPosts) {
            <button type="button" [class]="secondary" (click)="adding.set(true)">
              Aggiungi post
            </button>
          }
          <p role="status" class="text-sm text-muted">{{ progress() }}</p>
        </div>
        @if (room() <= 0) {
          <p class="text-sm text-muted">Hai raggiunto il massimo di {{ maxPhotos }} foto.</p>
        }
        <input #picker type="file" multiple hidden [accept]="accept" (change)="pick(picker)" />
      }
    }
    @if (opened() !== null) {
      <app-photo-viewer [start]="opened()!" [readonly]="readonly()" (closed)="opened.set(null)" />
    }
  `,
})
export class PhotosAndPosts {
  protected readonly store = inject(AttachmentsStore);
  private readonly files = inject(PhotoFiles);
  private readonly confirm = inject(Confirm);

  /** Only to look at: beside a map as large as the window. */
  readonly readonly = input(false);
  /** Classes of the columns of the grid: a card is narrower than a page. */
  readonly columns = input('grid-cols-3 sm:grid-cols-5');

  /** The place of the photo open large. */
  protected readonly opened = signal<number | null>(null);
  protected readonly adding = signal(false);
  protected readonly progress = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly room = computed(() => MAX_PHOTOS - this.store.photos().length);

  protected readonly accept = PHOTO_TYPES;
  protected readonly maxPhotos = MAX_PHOTOS;
  protected readonly maxPosts = MAX_POSTS;
  protected readonly secondary = button('secondary');

  protected thumbnail(id: number): string {
    return photoUrl(id, 'thumbnail');
  }

  protected async pick(picker: HTMLInputElement): Promise<void> {
    const chosen = [...(picker.files ?? [])];
    // Without this, picking the same files again would not count as a change
    picker.value = '';
    const taken = chosen.slice(0, this.room());
    const target = this.store.target();
    this.error.set(null);
    let problem: string | null = null;
    // One at a time: a phone has no room for ten open photos
    for (const [i, file] of taken.entries()) {
      this.progress.set(
        taken.length > 1 ? `Carico la foto ${i + 1} di ${taken.length}…` : 'Carico la foto…',
      );
      let photo: Blob;
      try {
        photo = await this.reduced(file);
      } catch (error) {
        // This one cannot be: the others can
        problem = (error as Error).message;
        continue;
      }
      // The page went on to another activity: these are not of that one
      if (this.store.target() !== target) {
        break;
      }
      try {
        await this.store.addPhoto(photo);
      } catch (error) {
        problem = describeAttachmentError(error, 'photo');
        break;
      }
    }
    this.progress.set(null);
    this.error.set(
      problem ??
        (chosen.length > taken.length
          ? `Ho aggiunto solo le prime ${taken.length}: il massimo è ${MAX_PHOTOS} foto.`
          : null),
    );
  }

  protected async removePost(post: Post): Promise<void> {
    if (!this.confirm.ask(`Eliminare il post «${post.title}» da qui? Su Instagram resta.`)) {
      return;
    }
    this.error.set(null);
    try {
      await this.store.removePost(post.id);
    } catch (error) {
      this.error.set(describeAttachmentError(error, 'remove'));
    }
  }

  /** What is sent of a file. Fails with what to tell the person. */
  private async reduced(file: File): Promise<Blob> {
    const refusal = refusePhoto(file);
    if (refusal) {
      throw new Error(`«${file.name}» non è stata aggiunta. ${refusal}`);
    }
    let photo: OpenPhoto | undefined;
    try {
      photo = await this.files.open(file);
      return await this.files.reduce(photo);
    } catch {
      throw new Error(`Non riesco ad aprire «${file.name}»: il file potrebbe essere danneggiato.`);
    } finally {
      if (photo) {
        this.files.close(photo);
      }
    }
  }
}
