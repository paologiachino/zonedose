import { ComponentFixture, TestBed } from '@angular/core/testing';

import { settle } from '../../../testing/settle';
import { webcam } from '../../../testing/webcams';
import { WebcamPopover } from './webcam-popover';
import type { Webcam } from './webcams.service';

describe('WebcamPopover', () => {
  let fixture: ComponentFixture<WebcamPopover>;
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!;

  beforeEach(() => {
    // jsdom does not open dialogs over the page
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });
  afterEach(() => vi.useRealTimers());

  async function open(shown: Webcam): Promise<void> {
    fixture = TestBed.createComponent(WebcamPopover);
    fixture.componentRef.setInput('webcam', shown);
    await settle(fixture);
  }

  it('has the photo of these ten minutes, without telling its source the page', async () => {
    vi.useFakeTimers({ now: 25 * 60_000, toFake: ['Date'] });
    await open(webcam());
    const photo = el().querySelector('img')!;
    expect(photo.src).toBe('https://photos.test/1.jpg?2');
    expect(photo.alt).toBe('Webcam Synthetic village');
    expect(photo.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(el().textContent).toContain('Non è in diretta');
    expect(el().querySelector('a')!.href).toBe('https://photos.test/');
  });

  it('says when the photo does not load, and keeps the link; another webcam starts afresh', async () => {
    await open(webcam());
    el().querySelector('img')!.dispatchEvent(new Event('error'));
    await settle(fixture);
    expect(el().querySelector('img')).toBeNull();
    expect(el().textContent).toContain('non si carica');
    expect(el().querySelector('a')!.textContent).toContain('Synthetic photos');
    fixture.componentRef.setInput('webcam', webcam({ id: 'other' }));
    await settle(fixture);
    expect(el().querySelector('img')).not.toBeNull();
  });

  it.each([
    ['https://live.panoramica.it/valledaosta/x/?share=1', true],
    ['https://cervinia.panomax.com/matterhorn', true],
    ['https://panomax.com.evil.test/', false],
    ['https://evil.test/?live.panoramica.it/', false],
    ['http://live.panoramica.it/x', false],
    ['javascript:alert(1)', false],
  ])('shows in a frame only the sites that offer it: %s', async (embed_url, shown) => {
    await open(webcam({ image_url: null, embed_url }));
    const frame = el().querySelector('iframe');
    expect(frame !== null).toBe(shown);
    if (frame) {
      expect(frame.src).toBe(embed_url);
      expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation');
    } else {
      expect(el().textContent).toContain('non si carica');
    }
  });

  it('opens as large as the window, and closes alone', async () => {
    await open(webcam());
    const above = vi.fn();
    el().addEventListener('keydown', above);
    expect(el().querySelector('dialog')).toBeNull();
    button('Schermo intero').click();
    await settle(fixture);
    const dialog = el().querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-label')).toBe('Webcam Synthetic village');
    expect(dialog.querySelector('img')).not.toBeNull();
    // Esc is for the dialog: the map would close what is under it
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(above).not.toHaveBeenCalled();
    button('Chiudi').click();
    await settle(fixture);
    expect(el().querySelector('dialog')).toBeNull();
    expect(el().querySelector('img')).not.toBeNull();
  });
});
