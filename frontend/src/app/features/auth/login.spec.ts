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

  const SPORTS = [
    ['Ciclismo', 'Strada, gravel e mountain bike'],
    ['Corsa', 'Strada e pista'],
    ['Trail running', 'Sentieri, salite e discese'],
    ['Escursionismo', 'Montagna a piedi'],
    ['Sci di fondo', 'Classico e skating'],
    ['Padel', 'Partite e allenamenti'],
  ];

  function sportTiles(el: HTMLElement): HTMLElement[] {
    return [...el.querySelectorAll<HTMLElement>('#sports li')];
  }

  it('shows the six example sports in order, each with its caption', async () => {
    const tiles = sportTiles(await render());
    expect(tiles.length).toBe(6);
    tiles.forEach((li, i) => {
      expect(li.textContent).toContain(SPORTS[i][0]);
      expect(li.textContent).toContain(SPORTS[i][1]);
    });
  });

  it('shows a photo for every sport that has one and a placeholder for trail running', async () => {
    const tiles = sportTiles(await render());
    tiles.forEach((li) => {
      const isTrail = li.textContent?.includes('Trail running');
      expect(li.querySelector('img') === null).toBe(!!isTrail);
    });
    expect(tiles[2].textContent).toContain('foto in arrivo');
  });

  it('explains the features next to the sample activity', async () => {
    expect((await render()).querySelector('#features app-activity-preview')).not.toBeNull();
  });

  it('shows the footer with the approval note', async () => {
    expect((await render()).querySelector('app-site-footer')?.textContent).toContain(
      'Accesso su approvazione',
    );
  });

  it('uses no weight above bold and no ad hoc radius', async () => {
    const el = await render();
    expect(el.querySelectorAll('.font-extrabold').length).toBe(0);
    expect(el.querySelectorAll('[class*="rounded-["]').length).toBe(0);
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
