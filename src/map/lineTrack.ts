export type LonLat = [number, number];

const M_PER_DEG = 111_320;
const CELL_DEG = 0.005;
const TURN_REACH_M = 8;
const STICKY_SLACK_M = 25;
const AHEAD_DEG = 75;

export interface OnShape {
  shape: string;
  along: number;
  off: number;
}

export interface TrackHint {
  dir?: number;
  prefer?: string;
  heading?: number;
  near?: number;
}

export interface LineTracker {
  project(at: LonLat, hint?: TrackHint): OnShape | null;
  pointAt(shape: string, along: number): LonLat;
  bearingAt(shape: string, along: number): number;
}

interface Shape {
  id: string;
  dir?: number;
  points: LonLat[];
  cum: number[];
  k: number;
}

interface Candidate extends OnShape {
  bearing: number;
}

export const angleBetween = (a: number, b: number) => {
  const difference = Math.abs(a - b) % 360;
  return difference > 180 ? 360 - difference : difference;
};

export function headingOf(from: LonLat, to: LonLat) {
  const k = Math.cos((from[1] * Math.PI) / 180);
  return ((Math.atan2((to[0] - from[0]) * k, to[1] - from[1]) * 180) / Math.PI + 360) % 360;
}

export const metresBetween = (a: LonLat, b: LonLat) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * M_PER_DEG;

export function lineTracker(shapes: Record<string, LonLat[]>, dirOf: (shape: string) => number | undefined = () => undefined, maxOffM = 60): LineTracker {
  const list: Shape[] = [];
  const byId = new Map<string, Shape>();
  for (const [id, points] of Object.entries(shapes)) {
    if (points.length < 2) continue;
    const k = Math.cos((points[0][1] * Math.PI) / 180);
    const cum = [0];
    for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot((points[i][0] - points[i - 1][0]) * k, points[i][1] - points[i - 1][1]) * M_PER_DEG);
    const shape: Shape = { id, dir: dirOf(id), points, cum, k };
    list.push(shape);
    byId.set(id, shape);
  }

  const grid = new Map<string, [number, number][]>();
  list.forEach((shape, s) => {
    for (let i = 0; i + 1 < shape.points.length; i++) {
      const [ax, ay] = shape.points[i];
      const [bx, by] = shape.points[i + 1];
      for (let x = Math.floor(Math.min(ax, bx) / CELL_DEG); x <= Math.floor(Math.max(ax, bx) / CELL_DEG); x++)
        for (let y = Math.floor(Math.min(ay, by) / CELL_DEG); y <= Math.floor(Math.max(ay, by) / CELL_DEG); y++) {
          const key = `${x},${y}`;
          const cell = grid.get(key);
          if (cell) cell.push([s, i]);
          else grid.set(key, [[s, i]]);
        }
    }
  });

  function candidates(at: LonLat) {
    const found: Candidate[] = [];
    const cx = Math.floor(at[0] / CELL_DEG);
    const cy = Math.floor(at[1] / CELL_DEG);
    const seen = new Set<number>();
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const [s, i] of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          const key = s * 1_000_000 + i;
          if (seen.has(key)) continue;
          seen.add(key);
          const shape = list[s];
          const [ax, ay] = shape.points[i];
          const [bx, by] = shape.points[i + 1];
          const vx = (bx - ax) * shape.k;
          const vy = by - ay;
          const length = vx * vx + vy * vy;
          const t = length ? Math.max(0, Math.min(1, ((at[0] - ax) * shape.k * vx + (at[1] - ay) * vy) / length)) : 0;
          const off = Math.hypot((at[0] - (ax + (bx - ax) * t)) * shape.k, at[1] - (ay + (by - ay) * t)) * M_PER_DEG;
          if (off > maxOffM) continue;
          found.push({
            shape: shape.id,
            along: shape.cum[i] + (shape.cum[i + 1] - shape.cum[i]) * t,
            off,
            bearing: ((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360,
          });
        }
    return found;
  }

  const closest = (list: Candidate[]) => list.reduce((best, c) => (c.off < best.off ? c : best));

  function pointAt(id: string, along: number): LonLat {
    const shape = byId.get(id);
    if (!shape) return [0, 0];
    const { cum, points } = shape;
    if (along <= 0) return points[0];
    if (along >= cum[cum.length - 1]) return points[points.length - 1];
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= along) lo = mid;
      else hi = mid;
    }
    const part = (along - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [points[lo][0] + (points[hi][0] - points[lo][0]) * part, points[lo][1] + (points[hi][1] - points[lo][1]) * part];
  }

  return {
    project(at, hint = {}) {
      let found = candidates(at);
      if (!found.length) return null;
      const narrow = (keep: (c: Candidate) => boolean) => {
        const kept = found.filter(keep);
        if (kept.length) found = kept;
      };
      if (hint.dir !== undefined) narrow((c) => byId.get(c.shape)?.dir === hint.dir);
      if (hint.heading !== undefined) narrow((c) => angleBetween(c.bearing, hint.heading!) < AHEAD_DEG);
      const best = closest(found);
      if (hint.prefer) {
        const mine = found.filter((c) => c.shape === hint.prefer);
        if (mine.length) {
          const near = hint.near;
          const pick = near === undefined ? closest(mine) : mine.reduce((a, b) => (b.off + Math.abs(b.along - near) * 0.05 < a.off + Math.abs(a.along - near) * 0.05 ? b : a));
          if (pick.off <= best.off + STICKY_SLACK_M) return { shape: pick.shape, along: pick.along, off: pick.off };
        }
      }
      return { shape: best.shape, along: best.along, off: best.off };
    },
    pointAt,
    bearingAt(id, along) {
      return headingOf(pointAt(id, along - TURN_REACH_M), pointAt(id, along + TURN_REACH_M));
    },
  };
}
