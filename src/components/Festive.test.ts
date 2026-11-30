import { describe, expect, it } from 'vitest';
import { isFestiveSeason } from './Festive';

describe('isFestiveSeason', () => {
  it('runs from December to the ninth of January', () => {
    expect(isFestiveSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isFestiveSeason(new Date(2027, 0, 9, 23, 59))).toBe(true);
    expect(isFestiveSeason(new Date(2027, 0, 10, 0, 0))).toBe(false);
    expect(isFestiveSeason(new Date(2026, 10, 30))).toBe(false);
  });
});
