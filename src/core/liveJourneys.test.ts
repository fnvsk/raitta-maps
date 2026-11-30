import { describe, expect, it } from 'vitest';
import { applyLive, startClock, vehicleKeys } from './liveJourneys';
import type { Journey, Network } from './raptor';
import type { Stop, Vehicle } from './types';

const stop = (id: string, code: string): Stop => ({ id, code, name: id, lat: 61.5, lon: 23.7, zone: 'A', city: 'Tampere', lines: [] });
const network = {
  stops: [stop('a', '0001'), stop('b', '0002'), stop('c', '0003'), stop('d', '0004')],
  routes: [
    { line: '3', headsign: 'Hervanta', stops: Int32Array.from([0, 1]), offsets: Int32Array.from([0, 600]), raw: { l: '3', h: '', s: [], o: [], t: [] } },
    { line: '14', headsign: 'Vihioja', stops: Int32Array.from([2, 3]), offsets: Int32Array.from([0, 900]), raw: { l: '14', h: '', s: [], o: [], t: [] } },
  ],
  stopRoutes: [],
  transfers: [],
} as unknown as Network;

const vehicle = (line: string, start: string, delaySec: number, origin?: string): Vehicle => ({
  ref: `${line}-${start}`,
  line,
  mode: 'bus',
  lat: 0,
  lon: 0,
  bearing: 0,
  speedKmh: 20,
  delaySec,
  destinationStop: '',
  start,
  origin,
  onward: [],
});

const journey: Journey = {
  legs: [
    { line: '3', headsign: 'Hervanta', from: 0, to: 1, departure: 8 * 3600, arrival: 8 * 3600 + 600, walkBefore: 0, routeIndex: 0, boardOffset: 0 },
    { line: '14', headsign: 'Vihioja', from: 2, to: 3, departure: 8 * 3600 + 900, arrival: 8 * 3600 + 1800, walkBefore: 120, routeIndex: 1, boardOffset: 0 },
  ],
  walkStartS: 60,
  walkEndS: 60,
  leaveAt: 8 * 3600 - 60,
  arriveAt: 8 * 3600 + 1860,
};

describe('applyLive', () => {
  it('formats trip starts like the live feeds', () => {
    expect(startClock(8 * 3600 + 5 * 60)).toBe('0805');
    expect(startClock(25 * 3600)).toBe('0100');
    expect(startClock(-60)).toBe('2359');
  });

  it('moves the times of a late bus', () => {
    const [live] = applyLive([journey], network, vehicleKeys([vehicle('14', '0815', 240, '0003')]), 7 * 3600);
    expect(live.live?.delays).toEqual([null, 240]);
    expect(live.arriveAt).toBe(journey.arriveAt + 240);
    expect(live.live?.missed).toBe(false);
  });

  it('flags a change that can no longer be made', () => {
    const [live] = applyLive([journey], network, vehicleKeys([vehicle('3', '0800', 300), vehicle('14', '0815', -60)]), 7 * 3600);
    expect(live.live?.missed).toBe(true);
  });

  it('leaves other trips alone', () => {
    const [live] = applyLive([journey], network, vehicleKeys([vehicle('14', '0845', 300)]), 7 * 3600);
    expect(live).toBe(journey);
  });
});
