import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { roundCorners } from './match-shapes.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KINDS = new Set(['tram', 'light_rail', 'subway']);
const TOLERANCE_M = 0.7;

function simplify(points) {
  if (points.length < 3) return points;
  const k = Math.cos((points[0][1] * Math.PI) / 180) * 111_320;
  const xy = points.map(([x, y]) => [x * k, y * 111_320]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a];
    const dx = xy[b][0] - ax;
    const dy = xy[b][1] - ay;
    const length = Math.hypot(dx, dy) || 1e-9;
    let worst = -1;
    let far = TOLERANCE_M;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (xy[i][0] - ax) - dx * (xy[i][1] - ay)) / length;
      if (d > far) {
        far = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
const rails = JSON.parse(readFileSync(join(ROOT, '.cache', 'rails.json'), 'utf8'));
const features = rails.ways
  .filter((way) => KINDS.has(way.k))
  .map((way) => ({
    type: 'Feature',
    properties: { k: way.k === 'subway' ? 'metro' : 'tram', ...(way.t ? { t: 1 } : {}) },
    geometry: { type: 'LineString', coordinates: roundCorners(simplify(way.n.map((i) => rails.nodes[i])), 10).map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))]) },
  }));
const out = join(ROOT, 'public', 'data', 'tracks.json');
writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(`tracks: ${features.length} lines, ${(readFileSync(out).length / 1024).toFixed(0)} KB`);
