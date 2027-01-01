import { TestBed } from '@angular/core/testing';

import type { Met } from './met';
import { MetList } from './met-list';

const met = (away: number, passages: number): Met => ({
  poi: {
    key: 'osm:way/1',
    source: 'osm',
    kind: 'lake',
    name: 'Synthetic lake',
    at: [7.3, 45.7],
    altitude: null,
    owner: null,
    note: null,
    osmRef: 'way/1',
  },
  away,
  passages: Array.from({ length: passages }, (_, i) => ({
    metres: 1000 * i + 440,
    at: new Date(2026, 10, 1, 9 + i, 5),
  })),
});

describe('MetList', () => {
  async function text(m: Met): Promise<string> {
    const fixture = TestBed.createComponent(MetList);
    fixture.componentRef.setInput('met', [m]);
    await fixture.whenStable();
    const row = (fixture.nativeElement as HTMLElement).querySelector('li')!;
    return row.textContent!.replace(/\s+/g, ' ').trim();
  }

  it('says where and when, and how far a lake is', async () => {
    expect(await text(met(223, 2))).toBe(
      'Synthetic lakeLago · a 220 m dal tracciatokm 0,4 · 09:05km 1,4 · 10:05',
    );
    expect(await text(met(80, 1))).toBe('Synthetic lakeLagokm 0,4 · 09:05');
  });

  it('counts the passages of many laps after the first three', async () => {
    expect(await text(met(0, 4))).toMatch(/km 2,4 · 11:05e un’altra volta$/);
    expect(await text(met(0, 9))).toMatch(/km 2,4 · 11:05e altre 6 volte$/);
  });
});
