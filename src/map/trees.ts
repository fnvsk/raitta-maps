import type { Feature, FeatureCollection, Polygon } from 'geojson';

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

export const TREES_MIN_ZOOM = 15;
export const TREES_MAX = 2600;

const METRE = 111_320;
const GRID_LAT = 61;
const URBAN_SPACING: Record<TreeKind, number> = { wood: 9, park: 8, grass: 15 };
const URBAN_SKIP: Record<TreeKind, number> = { wood: 0.05, park: 0.1, grass: 0.35 };
const RURAL_SPACING: Record<TreeKind, number> = { wood: 26, park: 12, grass: 60 };
const RURAL_SKIP: Record<TreeKind, number> = { wood: 0.55, park: 0.2, grass: 1 };
const CONIFER: Record<TreeKind, number> = { wood: 0.55, park: 0.2, grass: 0.15 };
export const URBAN_BUILDINGS = 120;
const SIDES = 7;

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

function disc(lon: number, lat: number, radius: number, turn: number): [number, number][] {
  const metreLon = 1 / (METRE * Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= SIDES; i++) {
    const angle = turn + (i / SIDES) * Math.PI * 2;
    ring.push([lon + Math.cos(angle) * radius * metreLon, lat + (Math.sin(angle) * radius) / METRE]);
  }
  return ring;
}

const BLOCK_CELL = 0.0008;

export const TREE_FREE_LANDUSE = ['stadium', 'pitch', 'track', 'playground', 'railway', 'parking', 'bus_station', 'garages'];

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

export function plantTrees(areas: TreeArea[], view: TreeView, urban: boolean, blockers: [number, number][][][] = [], max = TREES_MAX): FeatureCollection<Polygon> {
  const blocked = blockerIndex(blockers);
  const SPACING = urban ? URBAN_SPACING : RURAL_SPACING;
  const SKIP = urban ? URBAN_SKIP : RURAL_SKIP;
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
    const spacing = SPACING[area.kind];
    const salt = area.kind === 'wood' ? 1 : area.kind === 'park' ? 2 : 3;
    const firstX = Math.floor((west * lonMetre) / spacing);
    const lastX = Math.ceil((east * lonMetre) / spacing);
    const firstY = Math.floor((south * METRE) / spacing);
    const lastY = Math.ceil((north * METRE) / spacing);
    if ((lastX - firstX) * (lastY - firstY) > 40_000) continue;
    for (let gx = firstX; gx <= lastX; gx++) {
      for (let gy = firstY; gy <= lastY; gy++) {
        const key = `${salt}:${gx}:${gy}`;
        if (seen.has(key)) continue;
        if (SKIP[area.kind] >= 1 || hash(gx, gy, salt) < SKIP[area.kind]) continue;
        const lon = ((gx + 0.15 + hash(gx, gy, salt + 7) * 0.7) * spacing) / lonMetre;
        const lat = ((gy + 0.15 + hash(gx, gy, salt + 13) * 0.7) * spacing) / METRE;
        if (lon < view.west || lon > view.east || lat < view.south || lat > view.north) continue;
        if (!inside(lon, lat, area.rings) || blocked(lon, lat)) continue;
        seen.add(key);
        const dx = (lon - centerLon) * lonMetre;
        const dy = (lat - centerLat) * METRE;
        spots.push({ lon, lat, kind: area.kind, seed: hash(gx, gy, salt + 29), distance: dx * dx + dy * dy });
      }
    }
  }
  spots.sort((a, b) => a.distance - b.distance);
  const features: Feature<Polygon>[] = [];
  const add = (lon: number, lat: number, radius: number, base: number, top: number, part: string, tone: number, turn: number) =>
    features.push({
      type: 'Feature',
      properties: { base: Number(base.toFixed(2)), top: Number(top.toFixed(2)), part, tone },
      geometry: { type: 'Polygon', coordinates: [disc(lon, lat, radius, turn)] },
    });
  for (const { lon, lat, kind, seed } of spots.slice(0, max)) {
    const size = 0.78 + ((seed * 7.31) % 1) * 0.5;
    const tone = Math.floor(((seed * 13.7) % 1) * 3);
    const turn = seed * Math.PI;
    const conifer = seed < CONIFER[kind];
    add(lon, lat, 0.32 * size, 0, 2.4 * size, 'trunk', 0, turn);
    if (conifer) {
      add(lon, lat, 2.3 * size, 1.8 * size, 4.6 * size, 'fir', tone, turn);
      add(lon, lat, 1.6 * size, 4.6 * size, 7 * size, 'fir', tone, turn + 0.4);
      add(lon, lat, 0.8 * size, 7 * size, 9.2 * size, 'fir', tone, turn + 0.8);
    } else {
      add(lon, lat, 2.6 * size, 2.1 * size, 5.9 * size, 'leaf', tone, turn);
      add(lon, lat, 1.8 * size, 5.9 * size, 7.6 * size, 'leaf', tone, turn + 0.5);
    }
  }
  return { type: 'FeatureCollection', features };
}
