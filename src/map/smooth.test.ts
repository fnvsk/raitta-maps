import { describe, expect, it } from 'vitest';
import { roundCorners } from './smooth';

describe('roundCorners', () => {
  it('rounds a right angle into an arc', () => {
    const corner: [number, number][] = [
      [23.76, 61.5],
      [23.761, 61.5],
      [23.761, 61.5005],
    ];
    const out = roundCorners(corner);
    expect(out.length).toBeGreaterThan(5);
    expect(out[0]).toEqual(corner[0]);
    expect(out.at(-1)).toEqual(corner[2]);
    expect(out.some(([x, y]) => x < 23.761 && y > 61.5)).toBe(true);
  });

  it('keeps straight lines as they are', () => {
    const line: [number, number][] = [
      [23.76, 61.5],
      [23.761, 61.5],
      [23.762, 61.5],
    ];
    expect(roundCorners(line)).toEqual(line);
  });
});
