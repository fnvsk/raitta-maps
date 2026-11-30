import { describe, expect, it } from 'vitest';
// @ts-expect-error untyped JS module
import { HOURS } from '../../server/api/_place-info.mjs';
import { DAYS, openingHoursOf, type Day, type DayHours } from './community';

const week = (open: (day: Day, i: number) => DayHours) => Object.fromEntries(DAYS.map((day, i) => [day, open(day, i)])) as Record<Day, DayHours>;

describe('openingHoursOf', () => {
  it('groups days that share hours', () => {
    const text = openingHoursOf(week((_, i) => (i < 5 ? { open: true, from: '09:00', to: '17:00' } : { open: i === 5, from: '10:00', to: '14:00' })));
    expect(text).toBe('Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off');
    expect(HOURS.test(text)).toBe(true);
  });

  it('writes one rule when every day is the same', () => {
    expect(openingHoursOf(week(() => ({ open: true, from: '00:00', to: '24:00' })))).toBe('Mo-Su 00:00-24:00');
  });

  it('keeps separate days apart', () => {
    const text = openingHoursOf(week((_, i) => ({ open: i % 2 === 0, from: '08:00', to: '16:00' })));
    expect(text.split('; ')).toHaveLength(7);
    expect(HOURS.test(text)).toBe(true);
  });
});
