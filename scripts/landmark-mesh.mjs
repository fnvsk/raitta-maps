import * as THREE from 'three';

const METRE = 111_320;
const GLASS_FLAG = 1;
const THEME_FLAG = 200;
const LEVEL_M = 3.66;
export const THEMED = 'theme';

const NAMED = {
  white: '#F2EFE8',
  red: '#B5533F',
  darkred: '#8E3B2E',
  brown: '#8A5A44',
  grey: '#9A9893',
  gray: '#9A9893',
  darkgrey: '#5E6062',
  darkgray: '#5E6062',
  lightgrey: '#C9C7C1',
  lightgray: '#C9C7C1',
  yellow: '#EBD58E',
  beige: '#E4D7B8',
  green: '#5E8F7B',
  darkgreen: '#3F5E50',
  blue: '#5B7A99',
  black: '#3A3D40',
  silver: '#B9BEC2',
  gold: '#D9B45A',
  orange: '#D9874A',
  cream: '#F0E6C8',
  ochre: '#C99A4B',
  pink: '#E7B7A6',
};

const WALL_BY_MATERIAL = {
  brick: '#A9563F',
  stone: '#A39E94',
  granite: '#8F8B84',
  wood: '#E3D3A2',
  timber_framing: '#E3D3A2',
  plaster: '#F0ECE3',
  concrete: '#D9D6D0',
  glass: '#6F8499',
};

const ROOF_BY_MATERIAL = {
  copper: '#6FAE98',
  metal: '#5B6266',
  tin: '#5B6266',
  roof_tiles: '#9B4A36',
  tile: '#9B4A36',
  tiles: '#9B4A36',
  slate: '#495055',
  wood: '#6E5A48',
  shingle: '#6E5A48',
  concrete: '#8E8C88',
  stone: '#7D7A74',
  glass: '#6F8499',
};

const WALL_PALETTE = ['#F0ECE3', '#F0ECE3', '#EBD9A6', '#A9563F', '#A39E94', '#9E4B3A', '#E9E2D0'];
const ROOF_PALETTE = ['#76847F', '#7F878C', '#6FAE98', '#79818A', '#9A5646'];
const GLASS = '#33465C';
const OPENING = '#2B2F36';
const CROSS = '#D9B45A';
const CLOCK = '#E6E0D0';

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

function parseColour(value) {
  if (!value) return null;
  const text = String(value).trim().toLowerCase().replace(/[\s_-]/g, '');
  if (NAMED[text]) return NAMED[text];
  if (/^#?[0-9a-f]{6}$/.test(text)) return text.startsWith('#') ? text : `#${text}`;
  if (/^#[0-9a-f]{3}$/.test(text)) return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  return null;
}

function soften(hex, towards = '#F4F1EA', amount = 0.18) {
  if (hex === THEMED) return THEMED;
  return `#${new THREE.Color(hex).lerp(new THREE.Color(towards), amount).getHexString()}`;
}

function brighten(hex) {
  const c = new THREE.Color(hex);
  const light = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return light < 0.34 ? soften(hex, '#AEB6BC', 0.45) : hex;
}

const metres = (value) => {
  if (value == null) return null;
  const match = String(value).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
};

class Mesh {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
  }

  vertex(p, n, rgba) {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.colors.push(rgba[0], rgba[1], rgba[2], rgba[3]);
  }

  tri(a, b, c, color, glass = false, outward = null) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(n[0], n[1], n[2]);
    if (length < 1e-9) return;
    n = n.map((value) => value / length);
    if (outward && n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2] < 0) {
      n = n.map((value) => -value);
      [b, c] = [c, b];
    }
    const rgba = rgbaOf(color, glass);
    this.vertex(a, n, rgba);
    this.vertex(b, n, rgba);
    this.vertex(c, n, rgba);
  }

  quad(a, b, c, d, color, glass = false, outward = null) {
    this.tri(a, b, c, color, glass, outward);
    this.tri(a, c, d, color, glass, outward);
  }

  geometry(source, color, place) {
    const g = source.index ? source.toNonIndexed() : source;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const rgba = rgbaOf(color, false);
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = place([p.getX(i), p.getY(i), p.getZ(i)]);
      const [nx, ny, nz] = place([n.getX(i), n.getY(i), n.getZ(i)], true);
      const length = Math.hypot(nx, ny, nz) || 1;
      this.vertex([x, y, z], [nx / length, ny / length, nz / length], rgba);
    }
  }

  get count() {
    return this.positions.length / 3;
  }
}

const colourCache = new Map();
function rgbaOf(color, glass) {
  if (color === THEMED) return [255, 255, 255, THEME_FLAG];
  const key = `${color}${glass ? 'g' : ''}`;
  let value = colourCache.get(key);
  if (!value) {
    const c = new THREE.Color(color);
    value = [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), glass ? GLASS_FLAG : 255];
    colourCache.set(key, value);
  }
  return value;
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function localRing(ring, lon0, lat0) {
  const lonMetre = METRE * Math.cos((lat0 * Math.PI) / 180);
  let points = ring.slice(0, -1).map(([lon, lat]) => [(lon - lon0) * lonMetre, (lat - lat0) * METRE]);
  points = points.filter((p, i) => {
    const q = points[(i + 1) % points.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.2;
  });
  let changed = true;
  while (changed && points.length > 3) {
    changed = false;
    for (let i = 0; i < points.length && points.length > 3; i++) {
      const a = points[(i + points.length - 1) % points.length];
      const b = points[i];
      const c = points[(i + 1) % points.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const span = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (Math.abs(cross) < span * 0.035) {
        points.splice(i, 1);
        changed = true;
      }
    }
  }
  if (points.length < 3) return null;
  if (ringArea(points) < 0) points.reverse();
  return points;
}

function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (const p of sorted.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function orientedBox(points) {
  const h = hull(points);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i];
    const b = h[(i + 1) % h.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-6) continue;
    const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const v = [-u[1], u[0]];
    let [minU, maxU, minV, maxV] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of h) {
      const pu = p[0] * u[0] + p[1] * u[1];
      const pv = p[0] * v[0] + p[1] * v[1];
      minU = Math.min(minU, pu);
      maxU = Math.max(maxU, pu);
      minV = Math.min(minV, pv);
      maxV = Math.max(maxV, pv);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, u, v, minU, maxU, minV, maxV };
  }
  let { u, v, minU, maxU, minV, maxV } = best;
  if (maxU - minU < maxV - minV) {
    [u, v] = [v, [-v[0], -v[1]]];
    [minU, maxU, minV, maxV] = [minV, maxV, -maxU, -minU];
  }
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  return {
    c: [u[0] * cu + v[0] * cv, u[1] * cu + v[1] * cv],
    u,
    v,
    L: (maxU - minU) / 2,
    W: (maxV - minV) / 2,
    area: best.area,
  };
}

function centroid(points) {
  let x = 0;
  let y = 0;
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const f = p[0] * q[1] - q[0] * p[1];
    x += (p[0] + q[0]) * f;
    y += (p[1] + q[1]) * f;
    a += f;
  }
  if (Math.abs(a) < 1e-9) return points[0];
  return [x / (3 * a), y / (3 * a)];
}

function insideRing([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function offsetRing(points, distance) {
  return points.map((p, i) => {
    const a = points[(i + points.length - 1) % points.length];
    const b = points[(i + 1) % points.length];
    const n1 = normalOf(a, p);
    const n2 = normalOf(p, b);
    let nx = n1[0] + n2[0];
    let ny = n1[1] + n2[1];
    const length = Math.hypot(nx, ny) || 1;
    nx /= length;
    ny /= length;
    const cos = Math.max(0.35, nx * n2[0] + ny * n2[1]);
    return [p[0] + (nx * distance) / cos, p[1] + (ny * distance) / cos];
  });
}

function normalOf(a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy) || 1;
  return [dy / length, -dx / length];
}

function walls(mesh, points, base, top, color) {
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const n = normalOf(a, b);
    mesh.quad([a[0], a[1], base], [b[0], b[1], base], [b[0], b[1], top], [a[0], a[1], top], color, false, [n[0], n[1], 0]);
  }
}

function cap(mesh, points, z, color, up = true) {
  const contour = points.map(([x, y]) => new THREE.Vector2(x, y));
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const [a, b, c] of faces) {
    mesh.tri([points[a][0], points[a][1], z], [points[b][0], points[b][1], z], [points[c][0], points[c][1], z], color, false, [0, 0, up ? 1 : -1]);
  }
}

function ridgeRoof(mesh, points, box, eave, rise, wallColor, roofColor, hipped) {
  const { c, u } = box;
  const reach = hipped ? Math.max(0, box.L - box.W) : box.L;
  const project = (p) => {
    const t = Math.max(-reach, Math.min(reach, (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1]));
    return [c[0] + u[0] * t, c[1] + u[1] * t, eave + rise];
  };
  for (let i = 0; i < points.length; i++) {
    const a = [...points[i], eave];
    const b = [...points[(i + 1) % points.length], eave];
    const pa = project(points[i]);
    const pb = project(points[(i + 1) % points.length]);
    const n = normalOf(points[i], points[(i + 1) % points.length]);
    const same = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < 0.05;
    const triangles = same ? [[a, b, pa]] : [[a, b, pb], [a, pb, pa]];
    for (const [p, q, r] of triangles) {
      const ux = q[0] - p[0];
      const uy = q[1] - p[1];
      const uz = q[2] - p[2];
      const vx = r[0] - p[0];
      const vy = r[1] - p[1];
      const vz = r[2] - p[2];
      const nz = ux * vy - uy * vx;
      const nl = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz) || 1;
      const vertical = Math.abs(nz / nl) < 0.12;
      mesh.tri(p, q, r, vertical ? wallColor : roofColor, false, vertical ? [n[0], n[1], 0] : [n[0] * 0.3, n[1] * 0.3, 1]);
    }
  }
}

function pyramidRoof(mesh, points, eave, rise, roofColor, smooth) {
  const apex = [...centroid(points), eave + rise];
  if (!smooth) {
    for (let i = 0; i < points.length; i++) {
      const a = [...points[i], eave];
      const b = [...points[(i + 1) % points.length], eave];
      const n = normalOf(points[i], points[(i + 1) % points.length]);
      mesh.tri(a, b, apex, roofColor, false, [n[0], n[1], 0.5]);
    }
    return;
  }
  const radius = points.reduce((sum, p) => sum + Math.hypot(p[0] - apex[0], p[1] - apex[1]), 0) / points.length;
  const cone = new THREE.ConeGeometry(radius, rise, Math.max(12, points.length), 1, true);
  mesh.geometry(cone, roofColor, ([x, y, z], normal) => (normal ? [x, -z, y] : [apex[0] + x, apex[1] - z, eave + rise / 2 + y]));
}

function latheRoof(mesh, points, box, eave, rise, color, profile) {
  const lathe = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 28);
  lathe.computeVertexNormals();
  const center = centroid(points);
  const sx = box.L;
  const sy = box.W;
  const { u, v } = box;
  mesh.geometry(lathe, color, ([x, y, z], normal) => {
    const a = normal ? x / sx : x * sx;
    const b = normal ? -z / sy : -z * sy;
    const h = normal ? y / rise : y * rise;
    const ex = u[0] * a + v[0] * b;
    const ey = u[1] * a + v[1] * b;
    return normal ? [ex, ey, h] : [center[0] + ex, center[1] + ey, eave + h];
  });
}

const DOME = Array.from({ length: 9 }, (_, i) => {
  const t = (i / 8) * (Math.PI / 2);
  return [Math.max(0.001, Math.cos(t)), Math.sin(t)];
});
const ONION = (() => {
  const profile = [[0.72, 0], [0.74, 0.08]];
  for (let i = 0; i <= 13; i++) {
    const t = i / 13;
    const r = t < 0.5 ? Math.sin((t / 0.5) * (Math.PI / 2)) * (1 + 0.22 * Math.sin((t / 0.5) * Math.PI)) : Math.cos(((t - 0.5) / 0.5) * (Math.PI / 2)) ** 1.5 * 1.08;
    profile.push([Math.max(0.001, r), 0.08 + t * 0.92]);
  }
  return profile;
})();

function windows(mesh, points, base, top, options = {}) {
  const height = top - base;
  if (height < 3.6) return;
  const spacing = options.spacing ?? 4.4;
  const bottom = base + (options.from ?? 0.24) * height;
  const tall = Math.min(options.maxHeight ?? 7.5, height * (options.share ?? 0.48));
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < (options.minEdge ?? 3.2)) continue;
    const count = Math.max(1, Math.floor(length / spacing));
    const step = length / count;
    const width = Math.min(options.maxWidth ?? 1.6, step * 0.42);
    const d = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const n = normalOf(a, b);
    const lift = 0.06;
    for (let k = 0; k < count; k++) {
      const s = (k + 0.5) * step;
      const cx = a[0] + d[0] * s + n[0] * lift;
      const cy = a[1] + d[1] * s + n[1] * lift;
      archPanel(mesh, [cx, cy], d, n, width, bottom, tall, options.color ?? GLASS, options.glass ?? false);
    }
  }
}

function archPanel(mesh, [cx, cy], d, n, width, bottom, tall, color, glass) {
  const half = width / 2;
  const spring = bottom + Math.max(0.2, tall - half);
  const at = (s, z) => [cx + d[0] * s, cy + d[1] * s, z];
  const outward = [n[0], n[1], 0];
  mesh.quad(at(-half, bottom), at(half, bottom), at(half, spring), at(-half, spring), color, glass, outward);
  const steps = 3;
  for (let i = 0; i < steps; i++) {
    const t0 = Math.PI - (i / steps) * Math.PI;
    const t1 = Math.PI - ((i + 1) / steps) * Math.PI;
    mesh.tri(at(0, spring), at(Math.cos(t0) * half, spring + Math.sin(t0) * half), at(Math.cos(t1) * half, spring + Math.sin(t1) * half), color, glass, outward);
  }
}

function disc(mesh, [cx, cy], d, n, z, radius, color) {
  const outward = [n[0], n[1], 0];
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const t0 = (i / steps) * Math.PI * 2;
    const t1 = ((i + 1) / steps) * Math.PI * 2;
    mesh.tri(
      [cx, cy, z],
      [cx + d[0] * Math.cos(t0) * radius, cy + d[1] * Math.cos(t0) * radius, z + Math.sin(t0) * radius],
      [cx + d[0] * Math.cos(t1) * radius, cy + d[1] * Math.cos(t1) * radius, z + Math.sin(t1) * radius],
      color,
      false,
      outward,
    );
  }
}

function crossAt(mesh, [x, y], z, size, color = CROSS) {
  const t = Math.max(0.12, size * 0.07);
  prism(mesh, [x, y], t, t, z, z + size, color);
  prism(mesh, [x, y], size * 0.55, t, z + size * 0.58, z + size * 0.58 + t * 1.3, color);
}

function prism(mesh, [x, y], w, d, base, top, color, u = [1, 0]) {
  const v = [-u[1], u[0]];
  const corner = (a, b) => [x + u[0] * a + v[0] * b, y + u[1] * a + v[1] * b];
  const points = [corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(w / 2, d / 2), corner(-w / 2, d / 2)];
  walls(mesh, points, base, top, color);
  cap(mesh, points, top, color);
}

function squareRing(center, u, side) {
  const v = [-u[1], u[0]];
  const h = side / 2;
  const corner = (a, b) => [center[0] + u[0] * a + v[0] * b, center[1] + u[1] * a + v[1] * b];
  return [corner(-h, -h), corner(h, -h), corner(h, h), corner(-h, h)];
}

function wings(points, box) {
  const frame = points.map((p) => {
    const dx = p[0] - box.c[0];
    const dy = p[1] - box.c[1];
    return [dx * box.u[0] + dy * box.u[1], dx * box.v[0] + dy * box.v[1]];
  });
  for (let i = 0; i < frame.length; i++) {
    const a = frame[i];
    const b = frame[(i + 1) % frame.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1.5) continue;
    const angle = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0])) % (Math.PI / 2);
    if (Math.min(angle, Math.PI / 2 - angle) > 0.2) return null;
  }
  const snap = (values) => [...new Set(values.map((value) => Math.round(value * 2) / 2))].sort((a, b) => a - b);
  const xs = snap(frame.map((p) => p[0]));
  const ys = snap(frame.map((p) => p[1]));
  if (xs.length > 14 || ys.length > 14) return null;
  const inside = xs.slice(0, -1).map((x, i) => ys.slice(0, -1).map((y, j) => insideRing([(x + xs[i + 1]) / 2, (y + ys[j + 1]) / 2], frame)));
  const covered = inside.map((row) => row.map(() => false));
  const rects = [];
  for (let round = 0; round < 4; round++) {
    let best = null;
    for (let i0 = 0; i0 < inside.length; i0++) {
      for (let j0 = 0; j0 < inside[0].length; j0++) {
        if (!inside[i0][j0]) continue;
        for (let i1 = i0; i1 < inside.length && inside[i1][j0]; i1++) {
          for (let j1 = j0; j1 < inside[0].length; j1++) {
            let full = true;
            for (let i = i0; i <= i1 && full; i++) if (!inside[i][j1]) full = false;
            if (!full) break;
            let fresh = 0;
            for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!covered[i][j]) fresh += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
            const w = xs[i1 + 1] - xs[i0];
            const h = ys[j1 + 1] - ys[j0];
            if (Math.min(w, h) < 2.5) continue;
            if (!best || fresh > best.fresh) best = { fresh, i0, i1, j0, j1, w, h };
          }
        }
      }
    }
    if (!best || best.fresh < 12) break;
    for (let i = best.i0; i <= best.i1; i++) for (let j = best.j0; j <= best.j1; j++) covered[i][j] = true;
    const cu = (xs[best.i0] + xs[best.i1 + 1]) / 2;
    const cv = (ys[best.j0] + ys[best.j1 + 1]) / 2;
    const alongU = best.w >= best.h;
    const u = alongU ? box.u : box.v;
    const v = alongU ? box.v : [-box.u[0], -box.u[1]];
    rects.push({
      c: [box.c[0] + box.u[0] * cu + box.v[0] * cv, box.c[1] + box.u[1] * cu + box.v[1] * cv],
      u,
      v,
      L: Math.max(best.w, best.h) / 2,
      W: Math.min(best.w, best.h) / 2,
    });
  }
  return rects.length ? rects : null;
}

function rectRing(rect) {
  const { c, u, v, L, W } = rect;
  const corner = (a, b) => [c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b];
  return [corner(-L, -W), corner(L, -W), corner(L, W), corner(-L, W)];
}

function wallColour(tags, seed) {
  return parseColour(tags['building:colour']) ?? WALL_BY_MATERIAL[tags['building:material']] ?? WALL_PALETTE[Math.floor(seed * WALL_PALETTE.length)];
}

function roofColour(tags, seed) {
  return brighten(parseColour(tags['roof:colour']) ?? ROOF_BY_MATERIAL[tags['roof:material']] ?? ROOF_PALETTE[Math.floor(seed * 7.3 * ROOF_PALETTE.length) % ROOF_PALETTE.length]);
}

function orthodox(tags) {
  return /orthodox/.test(tags.denomination ?? '') || /ortodoks/i.test(tags.name ?? '');
}

function christian(tags) {
  return !tags.religion || tags.religion === 'christian';
}

function shapeOf(tags) {
  const shape = tags['roof:shape'];
  if (!shape) return null;
  if (['gabled', 'round', 'gambrel', 'saltbox', 'half-hipped', 'side_hipped', 'crosspitched'].includes(shape)) return 'gabled';
  if (['hipped', 'mansard'].includes(shape)) return 'hipped';
  if (['pyramidal', 'cone', 'spire'].includes(shape)) return 'pyramidal';
  if (['dome', 'onion', 'flat', 'skillion'].includes(shape)) return shape;
  return 'flat';
}

function addPart(mesh, points, tags, seed, defaults) {
  const box = orientedBox(points);
  const base = metres(tags.min_height) ?? (metres(tags['building:min_level']) != null ? metres(tags['building:min_level']) * LEVEL_M : 0);
  const shape = shapeOf(tags) ?? defaults.shape ?? 'flat';
  let top = metres(tags.height) ?? (metres(tags['building:levels']) != null ? metres(tags['building:levels']) * LEVEL_M : null) ?? defaults.height ?? Math.max(base + 5, 8);
  let rise = metres(tags['roof:height']) ?? (metres(tags['roof:levels']) != null ? metres(tags['roof:levels']) * 2.8 : null);
  if (shape === 'flat') rise = 0;
  else if (rise == null) {
    if (shape === 'pyramidal') rise = Math.min(top - base, box.W * 2.2);
    else if (shape === 'dome') rise = box.W * 0.9;
    else if (shape === 'onion') rise = box.W * 2.2;
    else rise = Math.min(14, Math.max(1.5, box.W));
    if (tags.height == null) top += rise;
  }
  rise = Math.max(0, Math.min(rise, top - base - 0.5));
  const eave = top - rise;
  const wall = defaults.wall ?? wallColour(tags, seed);
  const roof = defaults.roof === THEMED ? THEMED : brighten(parseColour(tags['roof:colour']) ?? ROOF_BY_MATERIAL[tags['roof:material']] ?? defaults.roof);
  if (eave - base > 0.3) walls(mesh, points, base, eave, wall);
  if (base < 1.5 && eave - base > 3 && defaults.plinth !== false && Math.abs(ringArea(points)) > 30) {
    const plinth = offsetRing(points, 0.12);
    walls(mesh, plinth, base, base + 0.7, soften(wall, '#5B5650', 0.35));
  }
  if (defaults.windows && eave - base > 3.6 && base < 10 && Math.abs(ringArea(points)) > 25) {
    const tall = eave - base > box.W * 3.2 && box.L < 7;
    windows(mesh, points, base, eave, tall ? { spacing: 2.6, from: 0.66, share: 0.2, maxWidth: 0.9, color: OPENING, glass: false } : {});
  }
  if (shape === 'flat') cap(mesh, points, eave, roof);
  else if (shape === 'gabled' || shape === 'hipped') {
    const rects = box.area > 0 && Math.abs(ringArea(points)) / box.area < 0.8 ? wings(points, box) : null;
    if (rects && rects.length > 1) {
      cap(mesh, points, eave, roof);
      for (const rect of rects) ridgeRoof(mesh, rectRing(rect), rect, eave, Math.min(rise * (rect.W / box.W) * 1.15, rect.W * 1.3), wall, roof, shape === 'hipped');
    } else ridgeRoof(mesh, points, box, eave, rise, wall, roof, shape === 'hipped');
  } else if (shape === 'pyramidal') pyramidRoof(mesh, points, eave, rise, roof, points.length >= 10);
  else if (shape === 'dome') latheRoof(mesh, points, box, eave, rise, roof, DOME);
  else if (shape === 'onion') latheRoof(mesh, points, box, eave, rise, roof, ONION);
  else if (shape === 'skillion') cap(mesh, points, eave, roof);
  return { top: eave + rise, eave, base, box, shape, center: centroid(points) };
}

function tower(mesh, box, west, total, wall, roof, seed, orthodoxStyle, christianStyle) {
  const side = Math.max(3.6, Math.min(9, box.W * 2 * 0.56));
  const offset = box.L - side / 2;
  const center = [box.c[0] + box.u[0] * offset * west, box.c[1] + box.u[1] * offset * west];
  const ring = squareRing(center, box.u, side);
  const shaft = orthodoxStyle ? total - side * 1.6 : total - Math.max(side * 1.9, total * 0.34);
  walls(mesh, ring, 0, shaft, wall);
  walls(mesh, offsetRing(ring, 0.12), 0, 0.7, soften(wall, '#5B5650', 0.35));
  walls(mesh, offsetRing(ring, 0.22), shaft - 0.6, shaft, soften(wall, '#FFFFFF', 0.3));
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    const d = [(b[0] - a[0]) / side, (b[1] - a[1]) / side];
    const n = normalOf(a, b);
    const mid = [(a[0] + b[0]) / 2 + n[0] * 0.07, (a[1] + b[1]) / 2 + n[1] * 0.07];
    const opening = Math.min(2.6, shaft * 0.12);
    for (const s of [-side * 0.2, side * 0.2]) archPanel(mesh, [mid[0] + d[0] * s, mid[1] + d[1] * s], d, n, side * 0.18, shaft - 1 - opening, opening, OPENING, false);
    if (shaft > 14 && !orthodoxStyle) disc(mesh, mid, d, n, shaft - 2.2 - opening - side * 0.3, side * 0.2, CLOCK);
  }
  if (orthodoxStyle) {
    const drum = squareRing(center, box.u, side * 0.6);
    walls(mesh, drum, shaft, shaft + side * 0.4, wall);
    latheRoof(mesh, drum, { ...orientedBox(drum), L: side * 0.42, W: side * 0.42 }, shaft + side * 0.4, side * 1.2, '#5F9C86', ONION);
    crossAt(mesh, center, shaft + side * 1.6, Math.max(1.4, side * 0.3));
    return;
  }
  const spire = total - shaft;
  const octagon = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    return [center[0] + Math.cos(a) * side * 0.56, center[1] + Math.sin(a) * side * 0.56];
  });
  if (seed > 0.72) {
    pyramidRoof(mesh, ring, shaft, Math.min(spire, side * 0.5), roof, false);
    const lantern = squareRing(center, box.u, side * 0.42);
    walls(mesh, lantern, shaft + side * 0.35, shaft + side * 0.35 + side * 0.5, wall);
    pyramidRoof(mesh, lantern, shaft + side * 0.85, spire - side * 0.85, roof, false);
  } else pyramidRoof(mesh, seed > 0.4 ? octagon : ring, shaft, spire, roof, false);
  if (christianStyle) crossAt(mesh, center, total, Math.max(1.2, side * 0.28));
}


const MODEL_SKIN_M = 0.2;

const tall = (tags) => !!tags && (tags.height != null || tags['building:levels'] != null || tags.min_height != null);

const featureIds = (raw, tags) => {
  const marked = raw.startsWith('+');
  const id = marked ? raw.slice(1) : raw;
  const base = Number(id.slice(1)) * 10;
  const own = base + (id[0] === 'w' ? 2 : 3);
  return marked || tall(tags) ? [base, own] : [own];
};

const skin = (points) => (points ? offsetRing(points, MODEL_SKIN_M) : null);

export function hiddenIds(entry) {
  const hide = [];
  if (entry.rings.length) hide.push(...featureIds(entry.id, entry.tags));
  for (const outline of entry.outlines ?? []) hide.push(...featureIds(outline, null));
  for (const part of entry.parts ?? []) hide.push(...featureIds(part.id, part.tags));
  for (const cover of entry.covers ?? []) hide.push(...featureIds(cover, null));
  return hide;
}

export function landmarkMesh(entry) {
  const worship = entry.kind === 'worship' || !entry.kind;
  const rings = entry.rings.length ? entry.rings : entry.parts.map((part) => part.ring);
  const outer = rings.reduce((best, ring) => (Math.abs(ringArea(ring)) > Math.abs(ringArea(best)) ? ring : best));
  const lon0 = outer.slice(0, -1).reduce((sum, p) => sum + p[0], 0) / (outer.length - 1);
  const lat0 = outer.slice(0, -1).reduce((sum, p) => sum + p[1], 0) / (outer.length - 1);
  const points = entry.rings.length ? skin(localRing(outer, lon0, lat0)) : null;
  if (entry.rings.length && !points) return null;
  const tags = entry.tags;
  const seed = hash(entry.id);
  const area = points ? Math.abs(ringArea(points)) : 0;
  if (points && area < 12) return null;
  const wall = worship ? wallColour(tags, seed) : THEMED;
  const roof = worship ? roofColour(tags, seed) : THEMED;
  const mesh = new Mesh();
  const style = { orthodox: orthodox(tags), christian: worship && christian(tags) };
  const parts = (entry.parts ?? []).map((part) => ({ id: part.id, tags: part.tags, points: skin(localRing(part.ring, lon0, lat0)) })).filter((part) => part.points && Math.abs(ringArea(part.points)) > 1);
  const bell = tags.building === 'bell_tower' || tags['tower:type'] === 'bell_tower';
  const hide = [];
  if (entry.rings.length) hide.push(...featureIds(entry.id, tags));
  for (const outline of entry.outlines ?? []) hide.push(...featureIds(outline, null));
  for (const part of entry.parts ?? []) hide.push(...featureIds(part.id, part.tags));
  for (const cover of entry.covers ?? []) hide.push(...featureIds(cover, null));

  if (parts.length) {
    let tallest = null;
    for (const part of parts) {
      const own = worship ? parseColour(part.tags['building:colour']) ?? WALL_BY_MATERIAL[part.tags['building:material']] : null;
      const done = addPart(mesh, part.points, part.tags, seed, { wall: own ?? wall, roof, windows: worship, shape: 'flat', plinth: worship });
      if (['pyramidal', 'onion', 'dome'].includes(done.shape) && (!tallest || done.top > tallest.top)) tallest = done;
    }
    if (tallest && style.christian) crossAt(mesh, tallest.center, tallest.top, Math.max(1.2, Math.min(3, tallest.box.W * 0.5)));
  } else if (!worship) {
    addPart(mesh, points, tags, seed, { wall, roof, windows: false, plinth: false });
  } else if (bell) {
    const height = metres(tags.height) ?? Math.max(10, Math.sqrt(area) * 2.2);
    const done = addPart(mesh, points, { ...tags, height: String(height), 'roof:shape': tags['roof:shape'] ?? 'pyramidal', 'roof:height': tags['roof:height'] ?? String(Math.sqrt(area) * 0.9) }, seed, { wall, roof, windows: false, plinth: true });
    const box = done.box;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 2) continue;
      const d = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const n = normalOf(a, b);
      archPanel(mesh, [(a[0] + b[0]) / 2 + n[0] * 0.06, (a[1] + b[1]) / 2 + n[1] * 0.06], d, n, Math.min(1.6, length * 0.35), done.eave - 1 - Math.min(2.4, box.W * 1.2), Math.min(2.4, box.W * 1.2), OPENING, false);
    }
    if (style.christian) crossAt(mesh, done.center, done.top, 1.4);
  } else {
    const box = orientedBox(points);
    const small = area < 220 || tags.building === 'chapel';
    const tagged = metres(tags.height);
    const levels = metres(tags['building:levels']);
    let eave = levels != null ? Math.max(4, levels * LEVEL_M) : small ? 5 : area < 600 ? 8 : 11;
    if (tagged != null && tagged < 22) eave = Math.max(3.5, tagged - Math.min(14, Math.max(1.5, box.W)));
    const shape = shapeOf(tags) ?? (tags.religion === 'muslim' ? 'flat' : 'gabled');
    const rise = shape === 'flat' ? 0 : metres(tags['roof:height']) ?? Math.min(14, Math.max(1.8, box.W * (small ? 0.9 : 1)));
    const roofShape = shape === 'flat' ? 'flat' : ['onion', 'dome', 'pyramidal'].includes(shape) && area > 150 ? 'gabled' : tags['roof:shape'] ?? 'gabled';
    const done = addPart(mesh, points, { ...tags, height: String(eave + rise), 'roof:height': String(rise), 'roof:shape': roofShape }, seed, { wall, roof, windows: true });
    const west = box.u[0] > 0 ? -1 : 1;
    if (tags.religion === 'muslim') {
      latheRoof(mesh, points, { ...box, L: box.W * 0.7, W: box.W * 0.7 }, eave, box.W * 0.8, '#7FA8A0', DOME);
    } else if (!small && box.L > 6) {
      const total = tagged != null && tagged >= 22 ? tagged : eave + rise + Math.max(10, (eave + rise) * 1.25);
      tower(mesh, box, west, total, wall, roof, seed, style.orthodox, style.christian);
      if (style.orthodox) {
        const drum = squareRing(box.c, box.u, box.W * 0.7);
        walls(mesh, drum, eave + rise * 0.6, eave + rise + box.W * 0.3, wall);
        latheRoof(mesh, drum, { ...box, L: box.W * 0.45, W: box.W * 0.45 }, eave + rise + box.W * 0.3, box.W * 1.1, '#5F9C86', ONION);
      }
    } else if (style.christian && done.shape !== 'flat') {
      const at = [box.c[0] + box.u[0] * (box.L * 0.62) * west, box.c[1] + box.u[1] * (box.L * 0.62) * west];
      const turret = squareRing(at, box.u, 1.4);
      walls(mesh, turret, eave + rise * 0.5, eave + rise + 1.4, wall);
      pyramidRoof(mesh, turret, eave + rise + 1.4, 2.6, roof, false);
      crossAt(mesh, at, eave + rise + 4, 1);
    }
  }
  if (!mesh.count) return null;
  return { id: entry.id, kind: entry.kind ?? 'worship', lon: lon0, lat: lat0, mesh, hide, parts: parts.length };
}
