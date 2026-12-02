export type TreeKind = 'wood' | 'park' | 'grass';

export interface TreeArea {
  kind: TreeKind;
  rings: [number, number][][];
}

export interface TreeView {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface CityCircle {
  lat: number;
  lon: number;
  radiusM: number;
}

export const TREES_MIN_ZOOM = 15;
export const TREES_MAX = 3200;
export const TREE_AREA_PAD = 0.35;
export const TREE_AREA_STEP = 0.002;
export const TREE_REPLANT_ZOOM = 0.7;
export const TREE_TONES = 3;

const METRE = 111_320;
const GRID_LAT = 61;
const URBAN_SPACING: Record<TreeKind, number> = { wood: 9, park: 8, grass: 15 };
const URBAN_SKIP: Record<TreeKind, number> = { wood: 0.05, park: 0.1, grass: 0.35 };
const RURAL_SPACING: Record<TreeKind, number> = { wood: 26, park: 12, grass: 60 };
const RURAL_SKIP: Record<TreeKind, number> = { wood: 0.55, park: 0.2, grass: 1 };
const CONIFER: Record<TreeKind, number> = { wood: 0.55, park: 0.2, grass: 0.15 };
const BLOCK_CELL = 0.0008;

export const TREE_FREE_LANDUSE = ['stadium', 'pitch', 'track', 'playground', 'railway', 'parking', 'bus_station', 'garages'];

export function cityCircles(regions: { center: { lat: number; lon: number }; stops: number }[]): CityCircle[] {
  return regions.map(({ center, stops }) => ({ lat: center.lat, lon: center.lon, radiusM: Math.min(12_000, Math.max(3_000, 2_500 + Math.sqrt(stops) * 83)) }));
}

function inCity(lon: number, lat: number, cities: CityCircle[]) {
  const lonMetre = METRE * Math.cos((lat * Math.PI) / 180);
  return cities.some((city) => {
    const dx = (lon - city.lon) * lonMetre;
    const dy = (lat - city.lat) * METRE;
    return dx * dx + dy * dy < city.radiusM * city.radiusM;
  });
}

function hash(a: number, b: number, salt: number) {
  let h = (a * 374_761_393 + b * 668_265_263 + salt * 2_147_483_647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  h ^= h >>> 16;
  return (h >>> 0) / 4_294_967_296;
}

function inside(lon: number, lat: number, rings: [number, number][][]) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

function bounds(rings: [number, number][][]) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of rings[0] ?? []) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return { west, south, east, north };
}

function blockerIndex(blockers: [number, number][][][]) {
  const index = new Map<string, number[]>();
  blockers.forEach((rings, i) => {
    const box = bounds(rings);
    if (!Number.isFinite(box.west)) return;
    for (let x = Math.floor(box.west / BLOCK_CELL); x <= Math.floor(box.east / BLOCK_CELL); x++) {
      for (let y = Math.floor(box.south / BLOCK_CELL); y <= Math.floor(box.north / BLOCK_CELL); y++) {
        const key = `${x}:${y}`;
        const list = index.get(key);
        if (list) list.push(i);
        else index.set(key, [i]);
      }
    }
  });
  return (lon: number, lat: number) => {
    const list = index.get(`${Math.floor(lon / BLOCK_CELL)}:${Math.floor(lat / BLOCK_CELL)}`);
    return !!list && list.some((i) => inside(lon, lat, blockers[i]));
  };
}

export function plantTrees(areas: TreeArea[], view: TreeView, cities: CityCircle[], blockers: [number, number][][][] = [], max = TREES_MAX): TreeInstances {
  const blocked = blockerIndex(blockers);
  const lonMetre = METRE * Math.cos((GRID_LAT * Math.PI) / 180);
  const centerLon = (view.west + view.east) / 2;
  const centerLat = (view.south + view.north) / 2;
  const seen = new Set<string>();
  const spots: { lon: number; lat: number; kind: TreeKind; seed: number; distance: number }[] = [];
  for (const area of areas) {
    const box = bounds(area.rings);
    const west = Math.max(box.west, view.west);
    const east = Math.min(box.east, view.east);
    const south = Math.max(box.south, view.south);
    const north = Math.min(box.north, view.north);
    if (west >= east || south >= north) continue;
    const salt = area.kind === 'wood' ? 1 : area.kind === 'park' ? 2 : 3;
    for (const urban of [true, false]) {
      const spacing = (urban ? URBAN_SPACING : RURAL_SPACING)[area.kind];
      const skip = (urban ? URBAN_SKIP : RURAL_SKIP)[area.kind];
      if (skip >= 1) continue;
      const firstX = Math.floor((west * lonMetre) / spacing);
      const lastX = Math.ceil((east * lonMetre) / spacing);
      const firstY = Math.floor((south * METRE) / spacing);
      const lastY = Math.ceil((north * METRE) / spacing);
      if ((lastX - firstX) * (lastY - firstY) > 40_000) continue;
      for (let gx = firstX; gx <= lastX; gx++) {
        for (let gy = firstY; gy <= lastY; gy++) {
          const key = `${salt}:${spacing}:${gx}:${gy}`;
          if (seen.has(key)) continue;
          if (hash(gx, gy, salt) < skip) continue;
          const lon = ((gx + 0.15 + hash(gx, gy, salt + 7) * 0.7) * spacing) / lonMetre;
          const lat = ((gy + 0.15 + hash(gx, gy, salt + 13) * 0.7) * spacing) / METRE;
          if (lon < view.west || lon > view.east || lat < view.south || lat > view.north) continue;
          if (inCity(lon, lat, cities) !== urban) continue;
          if (!inside(lon, lat, area.rings) || blocked(lon, lat)) continue;
          seen.add(key);
          const dx = (lon - centerLon) * lonMetre;
          const dy = (lat - centerLat) * METRE;
          spots.push({ lon, lat, kind: area.kind, seed: hash(gx, gy, salt + 29), distance: dx * dx + dy * dy });
        }
      }
    }
  }
  spots.sort((a, b) => a.distance - b.distance);
  const lonMetre0 = METRE * Math.cos((centerLat * Math.PI) / 180);
  const leaf: number[] = [];
  const fir: number[] = [];
  for (const { lon, lat, kind, seed } of spots.slice(0, max)) {
    const target = seed < CONIFER[kind] ? fir : leaf;
    target.push((lon - centerLon) * lonMetre0, (lat - centerLat) * METRE, 0.8 + ((seed * 7.31) % 1) * 0.5, seed * Math.PI * 2, 0.86 + ((seed * 13.7) % 1) * 0.28);
  }
  return { lon: centerLon, lat: centerLat, leaf: new Float32Array(leaf), fir: new Float32Array(fir) };
}

export interface TreeInstances {
  lon: number;
  lat: number;
  leaf: Float32Array;
  fir: Float32Array;
}
