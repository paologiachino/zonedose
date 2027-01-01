import { lap } from '../../../testing/laps';
import { lapColumns, lapMarks, warmupEnd } from './laps';

const read = (laps: ReturnType<typeof lap>[], sport: 'cycling' | 'running') =>
  lapColumns(laps, sport).map((c) => [c.label, ...laps.map((l) => c.value(l))]);

describe('lapColumns', () => {
  it('has only what was measured in some lap', () => {
    const first = lap({ timer_s: 600, distance_m: 5000, average_hr: 120, average_power_w: 150 });
    expect(read([first, lap({ elapsed_s: 90 })], 'cycling')).toEqual([
      ['Durata', '10:00', '1:30'],
      ['Distanza', '5,00 km', '—'],
      ['Velocità', '30,0 km/h', '—'],
      ['FC media', '120 bpm', '—'],
      ['Potenza media', '150 W', '—'],
    ]);
  });

  it('says pace and steps for a run', () => {
    const run = lap({ timer_s: 300, distance_m: 1000, average_cadence_rpm: 85 });
    expect(read([run], 'running')).toEqual([
      ['Durata', '5:00'],
      ['Distanza', '1,00 km'],
      ['Passo', '5:00 /km'],
      ['Cadenza', '170 passi/min'],
    ]);
  });

  it('leaves out a distance that stays at zero', () => {
    expect(read([lap({ timer_s: 60, distance_m: 0 })], 'cycling')).toEqual([['Durata', '1:00']]);
  });
});

describe('the laps along the activity', () => {
  const seconds = [0, 10, 20, 30, 40];
  const laps = [
    lap({ number: 1, start_s: -5 }),
    lap({ number: 2, start_s: 15 }),
    lap({ number: 3, start_s: 30 }),
    lap({ number: 4, start_s: 99 }),
  ];

  it('are marked where they begin, but for the first and any past the end', () => {
    expect(lapMarks(laps, seconds)).toEqual([
      { index: 2, label: '2' },
      { index: 3, label: '3' },
    ]);
  });

  it('say where the warm-up ends', () => {
    expect(warmupEnd(laps, 0, seconds)).toBeNull();
    expect(warmupEnd(laps, 1, seconds)).toBe(2);
    expect(warmupEnd(laps, 2, seconds)).toBe(3);
    expect(warmupEnd(laps, 3, seconds)).toBeNull();
  });
});
