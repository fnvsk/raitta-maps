import type { LatLon } from './types';

const MAX_RECENT = 8;

export interface RecentPlace extends LatLon {
  name: string;
  detail: string;
}

const NEAR_LAT = 0.0015;
const NEAR_LON = 0.003;

const samePlace = (a: RecentPlace, b: RecentPlace) =>
  a.name.trim().toLowerCase() === b.name.trim().toLowerCase() && Math.abs(a.lat - b.lat) < NEAR_LAT && Math.abs(a.lon - b.lon) < NEAR_LON;

export const uniqueRecent = (recent: RecentPlace[]) => recent.filter((place, index) => recent.findIndex((other) => samePlace(other, place)) === index);

export const withRecent = (recent: RecentPlace[], place: RecentPlace) =>
  [place, ...recent.filter((other) => !samePlace(other, place))].slice(0, MAX_RECENT);
