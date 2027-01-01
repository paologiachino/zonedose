import { TestBed } from '@angular/core/testing';

import { SPORT_LABELS } from '../../features/activities/format';
import type { Sport } from '../../features/garmin/garmin.service';
import { ChipGroup } from './chip-group';
import { sportPath } from './sport-icon';

describe('sportPath', () => {
  it('has a drawing of its own for every sport', () => {
    const sports = Object.keys(SPORT_LABELS) as Sport[];
    const paths = sports.map((s) => sportPath(s));
    expect(paths.every((p) => p.startsWith('M'))).toBe(true);
    expect(new Set(paths).size).toBe(sports.length);
  });

  it('draws the type where it has one, also by its newer names, or else the sport', () => {
    expect(sportPath('running', 'trail_running')).not.toBe(sportPath('running'));
    expect(sportPath('winter', 'backcountry_skiing_snowboarding_ws')).toBe(
      sportPath('other', 'backcountry_skiing'),
    );
    // Routes have running among the others
    expect(sportPath('other', 'street_running')).toBe(sportPath('running'));
    expect(sportPath('other', 'paddelball')).toBe(sportPath('other'));
    // The sport is the hiker, the type a person who walks
    expect(sportPath('walking', 'walking')).not.toBe(sportPath('walking'));
    expect(sportPath('walking')).toBe(sportPath('hiking'));
  });

  it('comes before the label of a filter that stands for a sport', async () => {
    const fixture = TestBed.createComponent(ChipGroup);
    fixture.componentRef.setInput('label', 'Sport');
    fixture.componentRef.setInput('options', [
      { value: '', label: 'Tutti' },
      { value: 'winter', label: 'Sport invernali', sport: 'winter' },
    ]);
    await fixture.whenStable();
    const [all, winter] = (fixture.nativeElement as HTMLElement).querySelectorAll('button');
    expect(all.querySelector('svg')).toBeNull();
    expect(winter.querySelector('path')?.getAttribute('d')).toBe(sportPath('winter'));
    expect(winter.textContent?.trim()).toBe('Sport invernali');
  });
});
