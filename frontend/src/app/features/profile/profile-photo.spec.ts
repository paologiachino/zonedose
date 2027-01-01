import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FakeSession, provideFakeSession, USERS } from '../../../testing/fake-session';
import { settle } from '../../../testing/settle';
import { Confirm } from '../../core/confirm';
import { Area } from './crop';
import { OpenPhoto, PhotoFiles } from './photo-files';
import { ProfilePhoto } from './profile-photo';

const CROPPED = new Blob(['cropped'], { type: 'image/jpeg' });

/** Stands in for the browser's decoder and canvas, which jsdom does not have. */
class FakeFiles {
  opened: Blob[] = [];
  closed = 0;
  areas: Area[] = [];
  readable = true;

  async open(file: Blob): Promise<OpenPhoto> {
    this.opened.push(file);
    if (!this.readable) {
      throw new Error('unreadable');
    }
    return { url: 'data:,', width: 400, height: 200, image: document.createElement('img') };
  }

  async crop(_photo: OpenPhoto, area: Area): Promise<Blob> {
    this.areas.push(area);
    return CROPPED;
  }

  close(): void {
    this.closed++;
  }
}

describe('ProfilePhoto', () => {
  let fixture: ComponentFixture<ProfilePhoto>;
  let el: HTMLElement;
  let backend: HttpTestingController;
  let session: FakeSession;
  let files: FakeFiles;
  let confirmAnswer: boolean;

  function setup(photo_version: string | null = null): void {
    const [provider, fake] = provideFakeSession({ ...USERS.active, photo_version });
    session = fake;
    files = new FakeFiles();
    confirmAnswer = true;
    TestBed.configureTestingModule({
      providers: [
        provider,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PhotoFiles, useValue: files },
        { provide: Confirm, useValue: { ask: () => confirmAnswer } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProfilePhoto);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  }

  afterEach(() => backend.verify());

  const button = (label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  const alert = () => el.querySelector('[role=alert]')?.textContent;
  const editor = () => el.querySelector('app-photo-editor');

  async function click(label: string): Promise<void> {
    button(label)!.click();
    await settle(fixture);
  }

  async function pick(file: File): Promise<void> {
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await settle(fixture);
  }

  const jpeg = (size = 10) => {
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    Object.defineProperty(file, 'size', { value: size });
    return file;
  };

  it('shows who the person is, and offers to remove only a photo that exists', async () => {
    setup();
    expect(el.textContent).toContain('Ada Example');
    expect(el.textContent).toContain('ada@example.com');
    expect(button('Rimuovi')).toBeUndefined();

    session.setPhotoVersion('v1');
    await settle(fixture);
    expect(button('Rimuovi')).toBeTruthy();
  });

  it('shows the photo in a card with the three buttons in their roles', async () => {
    setup('v1');
    await settle(fixture);
    expect(
      el.querySelector('section[aria-label="Foto profilo"]')?.closest('app-card'),
    ).not.toBeNull();
    expect(button('Scegli dal PC')?.classList).toContain('border-line');
    expect(button('Usa foto Google')?.classList).toContain('border-line');
    expect(button('Rimuovi')?.classList).toContain('text-danger');
    expect(el.querySelector('app-user-avatar')?.classList).toContain('ring-pearl');
    const email = [...el.querySelectorAll('p')].find(
      (p) => p.textContent?.trim() === 'ada@example.com',
    )!;
    expect(email.classList).toContain('text-muted');
    expect(email.closest('.wrap-anywhere')).not.toBeNull();
    expect(el.innerHTML).not.toMatch(/red-|green-|font-display/);
  });

  it('opens a file from the computer, and saves only the framed square', async () => {
    setup();
    const file = jpeg();
    await pick(file);
    expect(files.opened).toEqual([file]);
    expect(editor()).not.toBeNull();

    await click('Salva');
    const request = backend.expectOne('/api/profile/photo');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toBe(CROPPED);
    expect(files.areas).toEqual([{ x: 100, y: 0, side: 200 }]);
    request.flush({ version: 'v1' });
    await settle(fixture);

    expect(session.user()?.photo_version).toBe('v1');
    expect(editor()).toBeNull();
    expect(files.closed).toBe(1);
    expect(el.querySelector('[role=status]')?.textContent).toContain('Foto salvata');
  });

  it('forgets the chosen file name, so the same file can be picked again', async () => {
    setup();
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    const cleared = vi.spyOn(input, 'value', 'set');
    await pick(jpeg());
    expect(cleared).toHaveBeenCalledWith('');
  });

  it('keeps the editor open when saving fails', async () => {
    setup();
    await pick(jpeg());
    await click('Salva');
    backend.expectOne('/api/profile/photo').flush(null, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);

    expect(alert()).toContain('non è stata salvata');
    expect(editor()).not.toBeNull();
    expect(button('Salva')!.disabled).toBe(false);
    expect(session.user()?.photo_version).toBeNull();
  });

  it('saves nothing when cancelled', async () => {
    setup();
    await pick(jpeg());
    await click('Annulla');
    expect(editor()).toBeNull();
    expect(files.closed).toBe(1);
  });

  it.each([
    [
      'another kind of file',
      new File(['x'], 'a.svg', { type: 'image/svg+xml' }),
      'JPEG, PNG o WebP',
    ],
    ['a file over 20 MB', jpeg(20 * 1024 * 1024 + 1), '20 MB'],
  ])('refuses %s without opening it', async (_label, file, message) => {
    setup();
    await pick(file);
    expect(alert()).toContain(message);
    expect(files.opened).toEqual([]);
    expect(editor()).toBeNull();
  });

  it('says when the browser cannot read the photo', async () => {
    setup();
    files.readable = false;
    await pick(jpeg());
    expect(alert()).toContain('Non riesco ad aprire');
    expect(editor()).toBeNull();
  });

  it('opens the Google photo in the same editor, saving nothing yet', async () => {
    setup();
    await click('Usa foto Google');
    const photo = new Blob(['google'], { type: 'image/jpeg' });
    backend.expectOne('/api/profile/photo/google').flush(photo);
    await settle(fixture);

    expect(files.opened).toEqual([photo]);
    expect(editor()).not.toBeNull();
  });

  it.each([
    [404, 'Esci e rientra'],
    [502, 'Google non risponde'],
    [0, 'Il server non risponde'],
  ])('explains a Google photo that does not arrive (%i)', async (status, message) => {
    setup();
    await click('Usa foto Google');
    const request = backend.expectOne('/api/profile/photo/google');
    if (status === 0) {
      request.error(new ProgressEvent('error'));
    } else {
      request.flush(new Blob(), { status, statusText: 'Error' });
    }
    await settle(fixture);

    expect(alert()).toContain(message);
    expect(button('Usa foto Google')!.disabled).toBe(false);
  });

  it('removes the photo only after confirmation', async () => {
    setup('v1');
    confirmAnswer = false;
    await click('Rimuovi');
    backend.expectNone('/api/profile/photo');

    confirmAnswer = true;
    await click('Rimuovi');
    const request = backend.expectOne('/api/profile/photo');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle(fixture);

    expect(session.user()?.photo_version).toBeNull();
    expect(el.querySelector('[role=status]')?.textContent).toContain('Foto rimossa');
  });

  it('closes the photo when the person leaves the page while framing it', async () => {
    setup();
    await pick(jpeg());
    fixture.destroy();
    expect(files.closed).toBe(1);
  });
});
