import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';

import { Confirm } from '../../core/confirm';
import { SessionService } from '../../core/session/session.service';
import { Card } from '../../shared/ui/card';
import { ALERT, button, NOTICE } from '../../shared/ui/ui-classes';
import { UserAvatar } from '../../shared/user-avatar';
import { Area } from './crop';
import { PhotoEditor } from './photo-editor';
import { OpenPhoto, PhotoFiles } from './photo-files';
import { describePhotoError, PhotoAction, ProfileService } from './profile.service';

/** What the server accepts too. Never SVG, which is a document and not a photo. */
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MEGABYTES = 20;

/**
 * Who the person is, and their photo: from a file or from Google, framed in the
 * editor, then saved. The file itself never leaves the browser.
 */
@Component({
  selector: 'app-profile-photo',
  imports: [Card, PhotoEditor, UserAvatar],
  template: `
    <app-card>
      <section aria-label="Foto profilo" class="flex flex-col gap-4">
        @if (error(); as message) {
          <p role="alert" [class]="ui.alert">
            {{ message }}
          </p>
        }
        @if (notice(); as message) {
          <p role="status" [class]="ui.notice">
            {{ message }}
          </p>
        }

        @if (photo(); as chosen) {
          <app-photo-editor
            [photo]="chosen"
            [busy]="busy()"
            (save)="save(chosen, $event)"
            (cancelled)="close()"
          />
        } @else {
          <div class="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
            <app-user-avatar class="h-24 w-24 text-4xl ring-4 ring-pearl" />
            <div class="flex max-w-full min-w-0 flex-col gap-3">
              @if (user(); as u) {
                <div class="wrap-anywhere">
                  @if (u.display_name) {
                    <p class="text-lg font-bold">{{ u.display_name }}</p>
                  }
                  <p class="text-sm text-muted">{{ u.email }}</p>
                </div>
              }
              <div class="flex flex-wrap justify-center gap-2 sm:justify-start">
                <button
                  #choose
                  type="button"
                  [class]="buttonClasses"
                  [disabled]="busy()"
                  (click)="picker.click()"
                >
                  Scegli dal PC
                </button>
                <button
                  type="button"
                  [class]="buttonClasses"
                  [disabled]="busy()"
                  (click)="useGoogle()"
                >
                  Usa foto Google
                </button>
                @if (user()?.photo_version) {
                  <button type="button" [class]="ui.danger" [disabled]="busy()" (click)="remove()">
                    Rimuovi
                  </button>
                }
              </div>
              <p class="text-xs text-muted">La foto la vedi solo tu.</p>
            </div>
          </div>
        }
        <input #picker type="file" hidden [accept]="accept" (change)="pick(picker)" />
      </section>
    </app-card>
  `,
})
export class ProfilePhoto {
  private readonly api = inject(ProfileService);
  private readonly files = inject(PhotoFiles);
  private readonly confirm = inject(Confirm);
  private readonly session = inject(SessionService);
  private readonly injector = inject(Injector);
  private readonly choose = viewChild<ElementRef<HTMLButtonElement>>('choose');

  protected readonly user = this.session.user;
  protected readonly accept = TYPES.join(',');
  protected readonly buttonClasses = button('secondary');
  protected readonly ui = { alert: ALERT, notice: NOTICE, danger: button('danger') };
  /** The photo being framed. */
  protected readonly photo = signal<OpenPhoto | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  private left = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      this.release();
    });
  }

  protected async pick(picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    // Without this, picking the same file again would not count as a change
    picker.value = '';
    if (!file) {
      return;
    }
    this.clearMessages();
    if (!TYPES.includes(file.type)) {
      this.error.set('Scegli una foto JPEG, PNG o WebP.');
    } else if (file.size > MAX_MEGABYTES * 1024 * 1024) {
      this.error.set(`La foto è troppo grande: al massimo ${MAX_MEGABYTES} MB.`);
    } else {
      this.busy.set(true);
      await this.open(file);
      this.busy.set(false);
    }
  }

  protected useGoogle(): Promise<void> {
    return this.run('google', async () => this.open(await this.api.googlePhoto()));
  }

  protected save(photo: OpenPhoto, area: Area): Promise<void> {
    return this.run('save', async () => {
      const version = await this.api.save(await this.files.crop(photo, area));
      this.session.setPhotoVersion(version);
      this.notice.set('Foto salvata.');
      this.close();
    });
  }

  protected async remove(): Promise<void> {
    if (!this.confirm.ask('Rimuovere la foto profilo? Viene cancellata dal server.')) {
      return;
    }
    await this.run('remove', async () => {
      await this.api.remove();
      this.session.setPhotoVersion(null);
      this.notice.set('Foto rimossa.');
      this.focusChoose();
    });
  }

  protected close(): void {
    this.release();
    this.focusChoose();
  }

  private async open(file: Blob): Promise<void> {
    try {
      const photo = await this.files.open(file);
      if (this.left) {
        this.files.close(photo);
      } else {
        this.photo.set(photo);
      }
    } catch {
      this.error.set('Non riesco ad aprire questa foto: il file potrebbe essere danneggiato.');
    }
  }

  private release(): void {
    const photo = this.photo();
    if (photo) {
      this.files.close(photo);
      this.photo.set(null);
    }
  }

  /** The button that had the focus is gone: the keyboard continues from the first one. */
  private focusChoose(): void {
    if (!this.left) {
      afterNextRender(() => this.choose()?.nativeElement.focus(), { injector: this.injector });
    }
  }

  private clearMessages(): void {
    this.error.set(null);
    this.notice.set(null);
  }

  private async run(action: PhotoAction, work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.clearMessages();
    try {
      await work();
    } catch (error) {
      this.error.set(describePhotoError(error, action));
    } finally {
      this.busy.set(false);
    }
  }
}
