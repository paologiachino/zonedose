import { TestBed } from '@angular/core/testing';

import { Login } from './login';

describe('Login', () => {
  async function render(error?: string): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Login);
    if (error !== undefined) {
      fixture.componentRef.setInput('error', error);
    }
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('links every sign-in button to the backend as a real navigation', async () => {
    const links = [...(await render()).querySelectorAll('a')].filter((a) =>
      a.textContent?.includes('Accedi'),
    );
    expect(links.length).toBe(2);
    links.forEach((a) => expect(a.getAttribute('href')).toBe('/api/auth/google/login'));
    expect(links.some((a) => a.textContent?.includes('Accedi con Google'))).toBe(true);
  });

  it('draws the hero instead of showing a photo', async () => {
    const header = (await render()).querySelector('header');
    expect(header?.querySelector('img')).toBeNull();
    expect(header?.querySelector('app-landing-track')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows a sign-in error inside the hero', async () => {
    expect((await render('failed')).querySelector('header [role=alert]')).not.toBeNull();
  });

  it('lists the four features', async () => {
    const text = (await render()).querySelector('#features')?.textContent ?? '';
    for (const title of [
      'Sincronizzazione Garmin',
      'Zone cardio e di potenza',
      'Training Effect e carico',
      'Traccia punto per punto',
    ]) {
      expect(text).toContain(title);
    }
  });

  it('scrolls to the features on the same page', async () => {
    const el = await render();
    const target = el.querySelector('#features') as HTMLElement;
    target.scrollIntoView = vi.fn();
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Scopri le funzioni'),
    );
    button?.click();
    expect(target.scrollIntoView).toHaveBeenCalled();
  });

  it('serves every image from the app itself', async () => {
    const images = [...(await render()).querySelectorAll('img')];
    expect(images.length).toBeGreaterThan(0);
    images.forEach((img) => expect(img.getAttribute('src')).toMatch(/^\/images\//));
  });

  it('shows a photo for every example sport', async () => {
    const tiles = [...(await render()).querySelectorAll('section li')].filter((li) =>
      ['Ciclismo', 'Corsa', 'Escursionismo', 'Sci di fondo', 'Padel'].some((name) =>
        li.textContent?.includes(name),
      ),
    );
    expect(tiles.length).toBe(5);
    tiles.forEach((li) => expect(li.querySelector('img')).not.toBeNull());
  });

  it('shows the footer with the approval note', async () => {
    expect((await render()).querySelector('app-site-footer')?.textContent).toContain(
      'Accesso su approvazione',
    );
  });

  it('shows no message without an error', async () => {
    expect((await render()).querySelector('[role=alert]')).toBeNull();
  });

  it.each([
    ['cancelled', 'annullato'],
    ['failed', 'non riuscito'],
    ['unverified_email', 'non è verificato'],
    ['unavailable', 'non è disponibile'],
    ['disabled', 'disattivato'],
    ['something-else', 'non riuscito'],
  ])('explains the error %s', async (code, text) => {
    expect((await render(code)).querySelector('[role=alert]')?.textContent).toContain(text);
  });
});
