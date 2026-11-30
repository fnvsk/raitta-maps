import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROUTE_SERVER = process.env.ROUTE_SERVER ?? 'https://route.raitta.fi';
const M_PER_DEG = 111_320;
const VERSION = 'v2';
const ROAD_PARALLEL = 3;
const AGREE_M = 70;
const RAIL_REACH_M = 35;
const RAIL_CANDIDATES = 6;
const RAIL_SIGMA_M = 10;
const RAIL_BETA_M = 25;
const RAIL_GRID_DEG = 0.002;
const RAIL_MODES = { tram: ['tram', 'light_rail'], metro: ['subway'], train: ['rail', 'narrow_gauge', 'light_rail'] };

const flat = (lat) => Math.cos((lat * Math.PI) / 180);
const metres = (a, b) => Math.hypot((b[0] - a[0]) * flat(a[1]), b[1] - a[1]) * M_PER_DEG;

function lengthOf(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += metres(points[i - 1], points[i]);
  return total;
}

function toSegment(p, a, b) {
  const k = flat(p[1]);
  const vx = (b[0] - a[0]) * k;
  const vy = b[1] - a[1];
  const length = vx * vx + vy * vy;
  const t = length ? Math.max(0, Math.min(1, (((p[0] - a[0]) * k) * vx + (p[1] - a[1]) * vy) / length)) : 0;
  const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { t, point: q, off: metres(p, q) };
}

function farthestFrom(points, line) {
  let worst = 0;
  for (const p of points) {
    let best = Infinity;
    for (let i = 1; i < line.length && best > 1; i++) best = Math.min(best, toSegment(p, line[i - 1], line[i]).off);
    worst = Math.max(worst, best);
  }
  return worst;
}

function densify(points, stepM) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const steps = Math.floor(metres(points[i - 1], points[i]) / stepM);
    for (let s = 1; s <= steps; s++) {
      const t = s / (steps + 1);
      out.push([points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t]);
    }
    out.push(points[i]);
  }
  return out;
}

function agrees(raw, matched) {
  if (matched.length < 2) return false;
  const ratio = lengthOf(matched) / Math.max(1, lengthOf(raw));
  if (ratio < 0.85 || ratio > 1.3) return false;
  return farthestFrom(raw, matched) <= AGREE_M && farthestFrom(densify(matched, 25), raw) <= AGREE_M;
}

export function decodePolyline6(text) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      byte = text.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < text.length) {
    lat += next();
    lon += next();
    points.push([lon / 1e6, lat / 1e6]);
  }
  return points;
}

async function matchRoad(points) {
  const body = {
    shape: points.map(([lon, lat]) => ({ lat, lon })),
    costing: 'bus',
    shape_match: 'map_snap',
    filters: { attributes: ['shape'], action: 'include' },
    trace_options: { search_radius: 40, gps_accuracy: 10, turn_penalty_factor: 300 },
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${ROUTE_SERVER}/trace_attributes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'RAITTA build script (https://raitta.fi)' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 400) return null;
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return json.shape ? decodePolyline6(json.shape) : null;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  return null;
}

class Heap {
  items = [];
  push(cost, node) {
    const items = this.items;
    items.push([cost, node]);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && items[l][0] < items[m][0]) m = l;
        if (r < items.length && items[r][0] < items[m][0]) m = r;
        if (m === i) break;
        [items[m], items[i]] = [items[i], items[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
}

function railGraph(rails, kinds) {
  const nodes = rails.nodes;
  const adjacency = new Map();
  const edges = [];
  const link = (a, b) => {
    const length = metres(nodes[a], nodes[b]);
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(a).push([b, length]);
    adjacency.get(b).push([a, length]);
    edges.push([a, b, length]);
  };
  for (const way of rails.ways) {
    if (!kinds.includes(way.k)) continue;
    for (let i = 1; i < way.n.length; i++) if (way.n[i - 1] !== way.n[i]) link(way.n[i - 1], way.n[i]);
  }
  const grid = new Map();
  edges.forEach(([a, b], e) => {
    const [ax, ay] = nodes[a];
    const [bx, by] = nodes[b];
    for (let x = Math.floor(Math.min(ax, bx) / RAIL_GRID_DEG); x <= Math.floor(Math.max(ax, bx) / RAIL_GRID_DEG); x++)
      for (let y = Math.floor(Math.min(ay, by) / RAIL_GRID_DEG); y <= Math.floor(Math.max(ay, by) / RAIL_GRID_DEG); y++) {
        const key = `${x},${y}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(e);
      }
  });

  function candidates(p) {
    const cx = Math.floor(p[0] / RAIL_GRID_DEG);
    const cy = Math.floor(p[1] / RAIL_GRID_DEG);
    const seen = new Set();
    const found = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const e of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (seen.has(e)) continue;
          seen.add(e);
          const [a, b, length] = edges[e];
          const hit = toSegment(p, nodes[a], nodes[b]);
          if (hit.off <= RAIL_REACH_M) found.push({ edge: e, a, b, length, t: hit.t, point: hit.point, off: hit.off });
        }
    return found.sort((x, y) => x.off - y.off).slice(0, RAIL_CANDIDATES);
  }

  function distances(from, limit) {
    const best = new Map();
    const previous = new Map();
    const heap = new Heap();
    const start = (node, cost) => {
      if (cost < (best.get(node) ?? Infinity)) {
        best.set(node, cost);
        previous.set(node, -1);
        heap.push(cost, node);
      }
    };
    start(from.a, from.t * from.length);
    start(from.b, (1 - from.t) * from.length);
    while (heap.size) {
      const [cost, node] = heap.pop();
      if (cost > (best.get(node) ?? Infinity) || cost > limit) continue;
      for (const [next, length] of adjacency.get(node) ?? []) {
        const total = cost + length;
        if (total < (best.get(next) ?? Infinity)) {
          best.set(next, total);
          previous.set(next, node);
          heap.push(total, next);
        }
      }
    }
    return { best, previous };
  }

  function route(from, to, search) {
    if (from.edge === to.edge) return { length: Math.abs(from.t - to.t) * from.length, nodes: [] };
    const viaA = (search.best.get(to.a) ?? Infinity) + to.t * to.length;
    const viaB = (search.best.get(to.b) ?? Infinity) + (1 - to.t) * to.length;
    const end = viaA <= viaB ? to.a : to.b;
    const length = Math.min(viaA, viaB);
    if (!Number.isFinite(length)) return null;
    const path = [];
    for (let node = end; node !== -1 && node !== undefined; node = search.previous.get(node)) path.push(node);
    return { length, nodes: path.reverse() };
  }

  return function match(raw) {
    const points = raw.filter((p, i) => i === 0 || metres(raw[i - 1], p) > 3);
    const layers = [];
    for (const p of points) {
      const found = candidates(p);
      if (found.length) layers.push({ p, found });
    }
    if (layers.length < Math.max(2, points.length * 0.7)) return null;

    const emission = (c) => (c.off / RAIL_SIGMA_M) ** 2 / 2;
    let costs = layers[0].found.map(emission);
    const back = [layers[0].found.map(() => null)];
    const legs = [null];
    for (let i = 1; i < layers.length; i++) {
      const straight = metres(layers[i - 1].p, layers[i].p);
      const limit = straight * 3 + 300;
      const next = layers[i].found.map(() => Infinity);
      const from = layers[i].found.map(() => -1);
      const paths = layers[i].found.map(() => null);
      layers[i - 1].found.forEach((a, ai) => {
        if (!Number.isFinite(costs[ai])) return;
        const search = distances(a, limit);
        layers[i].found.forEach((b, bi) => {
          const leg = route(a, b, search);
          if (!leg || leg.length > limit) return;
          const cost = costs[ai] + Math.abs(leg.length - straight) / RAIL_BETA_M + emission(b);
          if (cost < next[bi]) {
            next[bi] = cost;
            from[bi] = ai;
            paths[bi] = leg;
          }
        });
      });
      if (!next.some(Number.isFinite)) return null;
      costs = next;
      back.push(from);
      legs.push(paths);
    }

    let pick = costs.indexOf(Math.min(...costs));
    const chosen = [];
    for (let i = layers.length - 1; i >= 0; i--) {
      chosen.push([i, pick]);
      pick = back[i][pick];
    }
    chosen.reverse();
    const out = [];
    const push = (p) => {
      const last = out[out.length - 1];
      if (!last || metres(last, p) > 0.5) out.push(p);
    };
    chosen.forEach(([i, c]) => {
      if (i > 0) for (const node of legs[i][c].nodes) push(rails.nodes[node]);
      push(layers[i].found[c].point);
    });
    return out;
  };
}

function load(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export async function matchShapes(shapes, modeOfShape, { cacheFile, railsFile, log = console.log }) {
  const cache = load(cacheFile);
  const used = {};
  const rails = existsSync(railsFile) ? JSON.parse(readFileSync(railsFile, 'utf8')) : null;
  const matchers = {};
  const railMatcher = (mode) => {
    if (!rails || !RAIL_MODES[mode]) return null;
    matchers[mode] ??= railGraph(rails, RAIL_MODES[mode]);
    return matchers[mode];
  };

  const out = new Map();
  const roadQueue = [];
  let kept = 0;
  let matched = 0;
  for (const [id, points] of shapes) {
    const mode = modeOfShape(id) ?? 'bus';
    const key = createHash('sha1').update(`${VERSION}|${mode}|${JSON.stringify(points)}`).digest('hex');
    if (key in cache) {
      used[key] = cache[key];
      out.set(id, cache[key] ?? points);
      if (cache[key]) matched++;
      else kept++;
      continue;
    }
    if (mode === 'ferry') {
      used[key] = null;
      out.set(id, points);
      kept++;
      continue;
    }
    const rail = railMatcher(mode);
    if (rail) {
      let result = null;
      try {
        result = rail(points);
      } catch {
        result = null;
      }
      const good = result && agrees(points, result) ? result : null;
      used[key] = good;
      out.set(id, good ?? points);
      if (good) matched++;
      else kept++;
      continue;
    }
    roadQueue.push({ id, points, key });
  }

  let done = 0;
  const worker = async () => {
    for (;;) {
      const job = roadQueue.shift();
      if (!job) return;
      const result = await matchRoad(job.points);
      const good = result && agrees(job.points, result) ? result : null;
      used[job.key] = good;
      out.set(job.id, good ?? job.points);
      if (good) matched++;
      else kept++;
      if (++done % 100 === 0) log(`  matched ${done} road shapes`);
    }
  };
  await Promise.all(Array.from({ length: ROAD_PARALLEL }, worker));
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(used));
  log(`  shapes on real roads and tracks: ${matched}, left as published: ${kept}`);
  return out;
}

const heading = (a, b) => Math.atan2((b[0] - a[0]) * flat(a[1]), b[1] - a[1]);

export function roundCorners(points, radiusM = 14) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const ab = metres(a, b);
    const bc = metres(b, c);
    let turn = Math.abs(heading(b, c) - heading(a, b));
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const degrees = (turn * 180) / Math.PI;
    if (degrees < 6 || ab < 0.5 || bc < 0.5) {
      out.push(b);
      continue;
    }
    const r = Math.min(radiusM, ab * 0.45, bc * 0.45);
    const p0 = [b[0] + (a[0] - b[0]) * (r / ab), b[1] + (a[1] - b[1]) * (r / ab)];
    const p2 = [b[0] + (c[0] - b[0]) * (r / bc), b[1] + (c[1] - b[1]) * (r / bc)];
    const steps = Math.max(2, Math.min(8, Math.round(degrees / 10)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * b[1] + t * t * p2[1]]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export const _test = { railGraph, agrees, densify };
export const MATCH_CACHE_DIR = (root) => join(root, '.cache', 'matched');
