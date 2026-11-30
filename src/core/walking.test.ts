import { describe, expect, it } from 'vitest';
import { endNearest } from './walking';

describe('walks to a place in the water', () => {
  it('stops at the shore instead of going round the lake', () => {
    const path: [number, number][] = [
      [23.76, 61.497],
      [23.75, 61.505],
      [23.74, 61.512],
      [23.7, 61.512],
      [23.69, 61.53],
      [23.7, 61.55],
    ];
    const route = endNearest({ meters: 11000, seconds: 7800, path }, { lat: 61.52, lon: 23.745 });
    expect(route.path).toHaveLength(3);
    expect(route.meters).toBeLessThan(4000);
  });

  it('keeps a walk that reaches its end', () => {
    const path: [number, number][] = [
      [23.76, 61.497],
      [23.755, 61.5],
      [23.75, 61.503],
    ];
    expect(endNearest({ meters: 800, seconds: 600, path }, { lat: 61.503, lon: 23.75 }).path).toHaveLength(3);
  });
});
