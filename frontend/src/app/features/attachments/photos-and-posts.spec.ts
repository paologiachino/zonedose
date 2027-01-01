import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../testing/settle';
import { Confirm } from '../../core/confirm';
import { OpenPhoto, PhotoFiles } from '../profile/photo-files';
import { Attachments, Photo } from './attachments.service';
import { AttachmentsStore } from './attachments.store';
import { PhotosAndPosts } from './photos-and-posts';

const ON = '/api/attachments/activity/5';
const POST = { id: 1, url: 'https://www.instagram.com/p/SYNTHETIC1/', title: 'Synthetic post' };
const REDUCED = new Blob(['reduced'], { type: 'image/jpeg' });

/** Stands in for the browser's decoder and canvas, which jsdom does not have. */
class FakeFiles {
  opened = 0;
  closed = 0;

  async open(file: File): Promise<OpenPhoto> {
    if (file.name.startsWith('broken')) {
      throw new Error('unreadable');
    }
    this.opened++;
    return { url: 'data:,', width: 400, height: 200, image: document.createElement('img') };
  }

  async reduce(): Promise<Blob> {
    return REDUCED;
  }

  close(): void {
    this.closed++;
  }
}

describe('PhotosAndPosts', () => {
  let fixture: ComponentFixture<PhotosAndPosts>;
  let backend: HttpTestingController;
  let store: AttachmentsStore;
  let files: FakeFiles;
  let asked: string[];
  let answer: boolean;

  beforeEach(() => {
    files = new FakeFiles();
    asked = [];
    answer = true;
    // jsdom does not open dialogs over the page
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        AttachmentsStore,
        { provide: PhotoFiles, useValue: files },
        {
          provide: Confirm,
          useValue: { ask: (message: string) => (asked.push(message), answer) },
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    store = TestBed.inject(AttachmentsStore);
    fixture = TestBed.createComponent(PhotosAndPosts);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent!.replace(/\s+/g, ' ');
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === label || b.getAttribute('aria-label') === label,
    );
  const alert = () => el().querySelector('[role=alert]')?.textContent?.trim();
  const viewer = () => el().querySelector('dialog');
  const large = () => viewer()?.querySelector('img')?.getAttribute('src');
  const photos = (count: number): Photo[] =>
    Array.from({ length: count }, (_, i) => ({ id: i + 1, caption: null }));

  async function show(attached: Partial<Attachments> = {}): Promise<void> {
    void store.show({ on: 'activity', id: 5 });
    backend.expectOne(ON).flush({ photos: [], posts: [], ...attached });
    await settle(fixture);
  }

  async function click(label: string): Promise<void> {
    button(label)!.click();
    await settle(fixture);
  }

  async function pick(...names: string[]): Promise<void> {
    const input = el().querySelector<HTMLInputElement>('input[type=file]')!;
    const chosen = names.map((n) => new File(['x'], n, { type: 'image/jpeg' }));
    Object.defineProperty(input, 'files', { value: chosen, configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle(fixture);
  }

  /** The answer to the upload under way. */
  async function uploaded(id: number): Promise<void> {
    const request = backend.expectOne({ method: 'POST', url: `${ON}/photos` });
    expect(request.request.body).toBe(REDUCED);
    request.flush({ id, caption: null });
    await settle(fixture);
  }

  async function write(name: string, value: string): Promise<void> {
    const input = el().querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
  }

  it('says who sees them, and shows thumbnails and references', async () => {
    await show({ photos: [{ id: 7, caption: 'Synthetic view' }], posts: [POST] });
    expect(text()).toContain('Li vedi solo tu.');
    expect(el().querySelector('img')!.getAttribute('src')).toBe(
      '/api/attachments/photos/7/thumbnail',
    );
    expect(button('Apri la foto 1: Synthetic view')).toBeTruthy();
    const link = el().querySelector('a')!;
    expect(link.getAttribute('href')).toBe(POST.url);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    // Nothing of Instagram's in the page
    expect(el().querySelector('iframe, script, img[src*=instagram]')).toBeNull();
  });

  it('can be asked again when they did not come', async () => {
    void store.show({ on: 'activity', id: 5 });
    backend.expectOne(ON).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(alert()).toContain('Non è stato possibile');
    expect(button('Aggiungi foto')).toBeUndefined();
    button('Riprova')!.click();
    backend.expectOne(ON).flush({ photos: photos(1), posts: [] });
    await settle(fixture);
    expect(el().querySelectorAll('img')).toHaveLength(1);
  });

  it('adds photos one at a time, reduced, and says how far it is', async () => {
    await show();
    await pick('a.jpg', 'b.jpg');
    expect(text()).toContain('Carico la foto 1 di 2…');
    expect(button('Aggiungi foto')!.disabled).toBe(true);
    await uploaded(1);
    expect(text()).toContain('Carico la foto 2 di 2…');
    await uploaded(2);
    expect(text()).not.toContain('Carico');
    expect(el().querySelectorAll('img')).toHaveLength(2);
    expect(files.closed).toBe(2);
  });

  it('goes on after a file that is not a photo', async () => {
    await show();
    await pick('broken.jpg', 'b.jpg');
    await uploaded(1);
    expect(alert()).toContain('«broken.jpg»');
    expect(el().querySelectorAll('img')).toHaveLength(1);
  });

  it('stops when the server refuses', async () => {
    await show();
    await pick('a.jpg', 'b.jpg');
    backend
      .expectOne(`${ON}/photos`)
      .flush(null, { status: 422, statusText: 'Unprocessable Entity' });
    await settle(fixture);
    expect(alert()).toContain('300 foto');
    expect(button('Aggiungi foto')!.disabled).toBe(false);
  });

  it('adds up to ten', async () => {
    await show({ photos: photos(9) });
    await pick('a.jpg', 'b.jpg');
    await uploaded(10);
    expect(alert()).toContain('solo le prime 1');
    expect(button('Aggiungi foto')).toBeUndefined();
    expect(text()).toContain('il massimo di 10 foto');
  });

  it('does not add to another activity what was chosen for the one before', async () => {
    await show();
    await pick('a.jpg', 'b.jpg');
    const first = backend.expectOne(`${ON}/photos`);
    void store.show({ on: 'activity', id: 6 });
    backend.expectOne('/api/attachments/activity/6').flush({ photos: [], posts: [] });
    first.flush({ id: 1, caption: null });
    await settle(fixture);
    // No other request, and the photo is not among those of the other activity
    expect(el().querySelectorAll('img')).toHaveLength(0);
  });

  it('adds a post, and explains an address that is not one', async () => {
    await show();
    await click('Aggiungi post');
    expect(button('Salva post')!.disabled).toBe(true);
    await write('post-url', ' https://www.instagram.com/share/x ');
    await write('post-title', ' Synthetic post ');
    await click('Salva post');
    const refused = backend.expectOne(`${ON}/posts`);
    expect(refused.request.body).toEqual({
      url: 'https://www.instagram.com/share/x',
      title: 'Synthetic post',
    });
    refused.flush(null, { status: 422, statusText: 'Unprocessable Entity' });
    await settle(fixture);
    expect(alert()).toContain('/share/');

    await write('post-url', POST.url);
    await click('Salva post');
    backend.expectOne(`${ON}/posts`).flush(POST);
    await settle(fixture);
    expect(el().querySelector('form')).toBeNull();
    expect(el().querySelector('a')!.textContent).toContain('Synthetic post');
  });

  it('deletes a post after asking', async () => {
    await show({ posts: [POST] });
    answer = false;
    await click('Elimina il post «Synthetic post»');
    expect(asked[0]).toContain('Su Instagram resta');
    answer = true;
    await click('Elimina il post «Synthetic post»');
    // Already gone, in another window
    backend
      .expectOne({ method: 'DELETE', url: '/api/attachments/posts/1' })
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    expect(el().querySelector('a')).toBeNull();
  });

  describe('a photo open large', () => {
    const key = async (name: string) => {
      viewer()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
      await settle(fixture);
    };

    it('goes through them with buttons and arrows, around the ends', async () => {
      await show({ photos: photos(3) });
      await click('Apri la foto 2');
      expect(viewer()!.open).toBe(true);
      expect(large()).toBe('/api/attachments/photos/2');
      expect(viewer()!.textContent).toMatch(/2\s+di 3/);
      await click('Foto successiva');
      expect(large()).toBe('/api/attachments/photos/3');
      await key('ArrowRight');
      expect(large()).toBe('/api/attachments/photos/1');
      await key('ArrowLeft');
      expect(large()).toBe('/api/attachments/photos/3');
      await click('Chiudi');
      expect(viewer()).toBeNull();
    });

    it('writes the caption, where the arrows move the cursor', async () => {
      await show({ photos: photos(2) });
      await click('Apri la foto 1');
      await click('Scrivi didascalia');
      await key('ArrowRight');
      expect(large()).toBe('/api/attachments/photos/1');
      el().querySelector<HTMLInputElement>('input[name=caption]')!.value = ' Synthetic view ';
      await click('Salva');
      const request = backend.expectOne({ method: 'PUT', url: '/api/attachments/photos/1' });
      expect(request.request.body).toEqual({ caption: 'Synthetic view' });
      request.flush(null);
      await settle(fixture);
      expect(viewer()!.querySelector('form')).toBeNull();
      expect(viewer()!.querySelector('img')!.alt).toBe('Synthetic view');
      expect(button('Modifica didascalia')).toBeTruthy();
    });

    it('is deleted after asking: then the next one, and the viewer closes after the last', async () => {
      await show({ photos: photos(2) });
      await click('Apri la foto 2');
      for (const [id, next] of [
        [2, '/api/attachments/photos/1'],
        [1, undefined],
      ] as const) {
        await click('Elimina foto');
        backend.expectOne({ method: 'DELETE', url: `/api/attachments/photos/${id}` }).flush(null);
        await settle(fixture);
        expect(large()).toBe(next);
      }
      expect(asked).toHaveLength(2);
      expect(viewer()).toBeNull();
    });

    it('stays when it cannot be deleted', async () => {
      await show({ photos: photos(1) });
      await click('Apri la foto 1');
      await click('Elimina foto');
      backend
        .expectOne('/api/attachments/photos/1')
        .flush(null, { status: 500, statusText: 'Server Error' });
      await settle(fixture);
      expect(viewer()!.querySelector('[role=alert]')!.textContent).toContain(
        'Non è stato eliminato',
      );
      expect(large()).toBe('/api/attachments/photos/1');
    });

    it('is only to look at where nothing can be changed', async () => {
      fixture.componentRef.setInput('readonly', true);
      await show({ photos: photos(1) });
      expect(text()).not.toContain('Aggiungi');
      await click('Apri la foto 1');
      expect(button('Elimina foto')).toBeUndefined();
      expect(button('Scrivi didascalia')).toBeUndefined();
      expect(button('Foto successiva')).toBeUndefined();
    });
  });
});
