export type LonLat = [number, number];

const M_PER_DEG = 111_320;
const MIN_TURN_DEG = 6;

const flat = (lat: number) => Math.cos((lat * Math.PI) / 180);
const metres = (a: LonLat, b: LonLat) => Math.hypot((b[0] - a[0]) * flat(a[1]), b[1] - a[1]) * M_PER_DEG;
const heading = (a: LonLat, b: LonLat) => Math.atan2((b[0] - a[0]) * flat(a[1]), b[1] - a[1]);

export function roundCorners(points: LonLat[], radiusM = 14): LonLat[] {
  if (points.length < 3) return points;
  const out: LonLat[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const ab = metres(a, b);
    const bc = metres(b, c);
    let turn = Math.abs(heading(b, c) - heading(a, b));
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const degrees = (turn * 180) / Math.PI;
    if (degrees < MIN_TURN_DEG || ab < 0.5 || bc < 0.5) {
      out.push(b);
      continue;
    }
    const r = Math.min(radiusM, ab * 0.45, bc * 0.45);
    const p0: LonLat = [b[0] + (a[0] - b[0]) * (r / ab), b[1] + (a[1] - b[1]) * (r / ab)];
    const p2: LonLat = [b[0] + (c[0] - b[0]) * (r / bc), b[1] + (c[1] - b[1]) * (r / bc)];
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

const cache = new WeakMap<LonLat[], LonLat[]>();

export function smoothed(points: LonLat[]): LonLat[] {
  let done = cache.get(points);
  if (!done) {
    done = roundCorners(points);
    cache.set(points, done);
  }
  return done;
}
