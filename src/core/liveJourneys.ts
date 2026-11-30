import type { Journey, Network } from './raptor';
import type { Vehicle } from './types';

const CHANGE_MIN_S = 60;
const SHOWN_DELAY_S = 60;

export interface LiveInfo {
  delays: (number | null)[];
  vehicles: (string | null)[];
  missed: boolean;
  late: boolean;
  scheduledLeaveAt: number;
  scheduledArriveAt: number;
}

export type LiveJourney = Journey & { live?: LiveInfo };

export function startClock(seconds: number) {
  const minutes = Math.floor((((seconds % 86400) + 86400) % 86400) / 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`;
}

export function vehicleKeys(vehicles: Vehicle[]) {
  const keys = new Map<string, Vehicle | null>();
  const add = (key: string, vehicle: Vehicle) => keys.set(key, keys.has(key) && keys.get(key)?.ref !== vehicle.ref ? null : vehicle);
  for (const vehicle of vehicles) {
    if (!vehicle.start || vehicle.delaySec === null) continue;
    add(`${vehicle.line}|${vehicle.start}`, vehicle);
    if (vehicle.origin) add(`${vehicle.line}|${vehicle.start}|${vehicle.origin}`, vehicle);
  }
  return keys;
}

export function applyLive(journeys: Journey[], network: Network, keys: Map<string, Vehicle | null>, nowS: number): LiveJourney[] {
  if (!keys.size) return journeys;
  return journeys.map((journey) => {
    let found = false;
    const vehicles: (string | null)[] = [];
    const delays = journey.legs.map((leg) => {
      if (leg.boardOffset === undefined || leg.routeIndex === undefined) {
        vehicles.push(null);
        return null;
      }
      const route = network.routes[leg.routeIndex];
      const start = startClock(leg.departure - leg.boardOffset);
      const origin = network.stops[route.stops[0]]?.code;
      const exact = origin ? keys.get(`${leg.line}|${start}|${origin}`) : undefined;
      const vehicle = exact ?? keys.get(`${leg.line}|${start}`);
      if (!vehicle || vehicle.delaySec === null) {
        vehicles.push(null);
        return null;
      }
      found = true;
      vehicles.push(vehicle.ref);
      return Math.round(vehicle.delaySec);
    });
    if (!found) return journey;
    const shift = (i: number) => delays[i] ?? 0;
    const legs = journey.legs.map((leg, i) => ({ ...leg, departure: leg.departure + shift(i), arrival: leg.arrival + shift(i) }));
    const catchable = journey.leaveAt >= nowS - 30;
    const missed = legs.some((leg, i) => i > 0 && legs[i - 1].arrival + leg.walkBefore + CHANGE_MIN_S > leg.departure) || (catchable && legs[0].departure - journey.walkStartS < nowS - 30);
    const leaveAt = legs[0].departure - journey.walkStartS;
    const arriveAt = legs[legs.length - 1].arrival + journey.walkEndS;
    return {
      ...journey,
      legs,
      leaveAt,
      arriveAt,
      live: {
        delays,
        vehicles,
        missed,
        late: delays.some((d) => d !== null && Math.abs(d) >= SHOWN_DELAY_S),
        scheduledLeaveAt: journey.leaveAt,
        scheduledArriveAt: journey.arriveAt,
      },
    };
  });
}
