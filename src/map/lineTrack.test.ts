import { describe, expect, it } from 'vitest';
import { angleBetween, lineTracker } from './lineTrack';

const east: [number, number][] = [
  [23.76, 61.5],
  [23.762, 61.5],
  [23.764, 61.5],
];
const west: [number, number][] = [...east].reverse();

describe('lineTracker', () => {
  it('puts a point that is off the road back onto the line', () => {
    const tracker = lineTracker({ a: east });
    const on = tracker.project([23.761, 61.5002])!;
    expect(on.shape).toBe('a');
    expect(on.off).toBeGreaterThan(15);
    const [lon, lat] = tracker.pointAt(on.shape, on.along);
    expect(lat).toBeCloseTo(61.5, 6);
    expect(lon).toBeCloseTo(23.761, 4);
  });

  it('faces along the road', () => {
    const tracker = lineTracker({ a: east });
    const on = tracker.project([23.761, 61.50005])!;
    expect(angleBetween(tracker.bearingAt(on.shape, on.along), 90)).toBeLessThan(1);
  });

  it('picks the direction the vehicle is driving', () => {
    const tracker = lineTracker({ a: east, b: west });
    expect(tracker.project([23.761, 61.5], { heading: 270 })!.shape).toBe('b');
    expect(tracker.project([23.761, 61.5], { heading: 90 })!.shape).toBe('a');
  });

  it('uses the direction of the trip when it is known', () => {
    const tracker = lineTracker({ a: east, b: west }, (shape) => (shape === 'a' ? 0 : 1));
    expect(tracker.project([23.761, 61.5], { dir: 1 })!.shape).toBe('b');
  });

  it('stays on the shape it was already on', () => {
    const tracker = lineTracker({ a: east, b: west });
    expect(tracker.project([23.761, 61.5], { prefer: 'b' })!.shape).toBe('b');
  });

  it('ignores points far from the line', () => {
    expect(lineTracker({ a: east }).project([23.761, 61.51])).toBeNull();
  });
});
