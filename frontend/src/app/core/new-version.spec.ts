import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withNavigationErrorHandler } from '@angular/router';

import { openInNewVersion, PageLoader } from './new-version';

@Component({ template: '' })
class Page {}

describe('openInNewVersion', () => {
  let opened: string[];
  let failure: Error;

  beforeEach(() => {
    opened = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: '', component: Page },
            { path: 'gone', loadComponent: () => Promise.reject(failure) },
          ],
          withNavigationErrorHandler(openInNewVersion),
        ),
        { provide: PageLoader, useValue: { open: (url: string) => opened.push(url) } },
      ],
    });
  });

  const go = (url: string) =>
    TestBed.inject(Router)
      .navigateByUrl(url)
      .catch(() => false);

  it.each([
    ['Chrome', 'Failed to fetch dynamically imported module: https://zonedose.test/chunk-A.js'],
    ['Safari', 'Importing a module script failed.'],
    ['Firefox', 'error loading dynamically imported module: https://zonedose.test/chunk-A.js'],
  ])('opens the address again when its code is gone, in %s', async (_browser, message) => {
    failure = new TypeError(message);
    await go('/');
    await go('/gone?a=2&b=1');
    expect(opened).toEqual(['/gone?a=2&b=1']);
  });

  it('does not go round in circles when the page just opened fails too', async () => {
    failure = new TypeError('Importing a module script failed.');
    await go('/gone');
    expect(opened).toEqual([]);
  });

  it('leaves the other errors alone', async () => {
    failure = new Error('something else');
    await go('/');
    await go('/gone');
    expect(opened).toEqual([]);
  });
});
