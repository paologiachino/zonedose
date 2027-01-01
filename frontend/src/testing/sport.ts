import { settle } from './settle';
import type { ComponentFixture } from '@angular/core/testing';

const words = (node: Element) => node.textContent?.replace(/\s+/g, ' ').trim() ?? '';

export const sportButton = (root: Element) =>
  root.querySelector<HTMLButtonElement>('button[name=route-sport]')!;

/** Chooses an entry of the menu of sports, by its name. */
export async function chooseSport(
  fixture: ComponentFixture<unknown>,
  root: Element,
  label: string,
): Promise<void> {
  sportButton(root).click();
  await settle(fixture);
  const option = [...root.querySelectorAll<HTMLElement>('[role=option]')].find(
    (o) => words(o) === label,
  );
  if (!option) {
    throw new Error(`No sport called ${label}`);
  }
  option.click();
  await settle(fixture);
}
