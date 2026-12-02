import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hiddenIds, landmarkMesh } from './landmark-mesh.mjs';
import { VEHICLE_MODELS } from './vehicle-models.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUTS = [join(ROOT, 'public', 'models', 'models.bin'), join(ROOT, 'native', 'app', 'src', 'main', 'assets', 'models.bin')];
const CELL_DIRS = [join(ROOT, 'public', 'models', 'landmarks'), join(ROOT, 'native', 'app', 'src', 'main', 'assets', 'models', 'landmarks')];
const HIDDEN_FILE = join(ROOT, 'src', 'map', 'hiddenBuildings.ts');
const LANDMARKS_FILE = process.argv.find((arg) => arg.startsWith('--landmarks='))?.slice(12) ?? join(ROOT, '..', 'raitta-osm', 'landmarks-osm.json');
const HAND_FIRST = new Set(['nasinneula', 'puijo', 'helsinki-station', 'turku-castle', 'temppeliaukio']);
const CELL_LAT = 0.5;
const CELL_LON = 1;
const BLOCK_LAT = 0.02;
const BLOCK_LON = 0.04;
const GLASS_FLAG = 1;

let random = 1;
const rand = () => {
  random = (random * 1_664_525 + 1_013_904_223) >>> 0;
  return random / 4_294_967_296;
};

function paint(geometry, color, glass = false) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(color);
  const count = g.getAttribute('position').count;
  const colors = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) colors.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), glass ? GLASS_FLAG : 255], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  g.deleteAttribute('uv');
  return g;
}

const at = (geometry, x, y, z) => geometry.translate(x, y, z);
const box = (w, h, d, x, y, z, color, glass) => paint(at(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z), color, glass);
const cylinder = (rTop, rBottom, h, x, y, z, color, segments = 40) => paint(at(new THREE.CylinderGeometry(rTop, rBottom, h, segments), x, y + h / 2, z), color);
const lathe = (profile, x, y, z, color, segments = 64) => paint(at(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), segments), x, y, z), color);
const dome = (r, x, y, z, color, squash = 1, segments = 48) => paint(at(new THREE.SphereGeometry(r, segments, 24, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, squash, 1), x, y, z), color);
const cone = (r, h, x, y, z, color, segments = 32) => paint(at(new THREE.ConeGeometry(r, h, segments), x, y + h / 2, z), color);
const pyramid = (w, h, x, y, z, color) => paint(at(new THREE.ConeGeometry(w / Math.SQRT2, h, 4).rotateY(Math.PI / 4), x, y + h / 2, z), color);

function onion(r, x, y, z, color, spire = '#D9B45A') {
  const profile = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const radius = r * (t < 0.55 ? Math.sin((t / 0.55) * (Math.PI / 2)) * (1 + 0.25 * Math.sin((t / 0.55) * Math.PI)) : Math.cos(((t - 0.55) / 0.45) * (Math.PI / 2)) ** 1.6 * 1.05);
    profile.push([Math.max(0.02, radius), t * r * 2.2]);
  }
  return [lathe([[r * 0.7, 0], [r * 0.72, r * 0.25], ...profile.map(([pr, ph]) => [pr, r * 0.25 + ph])], x, y, z, color, 40), cone(r * 0.12, r * 1.2, x, y + r * 2.6, z, spire, 12)];
}

function gable(length, width, height, x, y, z, color, alongX = true) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  g.translate(0, 0, -length / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  return paint(at(g, x, y, z), color);
}

function archWall(width, height, thickness, archWidth, archHeight, x, y, z, color, rotateY = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(width / 2, height);
  shape.lineTo(-width / 2, height);
  shape.closePath();
  const hole = new THREE.Path();
  const r = archWidth / 2;
  hole.moveTo(-r, 0);
  hole.lineTo(-r, archHeight - r);
  hole.absarc(0, archHeight - r, r, Math.PI, 0, true);
  hole.lineTo(r, 0);
  hole.closePath();
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 24 });
  g.translate(0, 0, -thickness / 2).rotateY(rotateY);
  return paint(at(g, x, y, z), color);
}

function columns(count, radius, height, from, to, y, z, color, capital = '#ECE7DC', alongX = true) {
  const parts = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const p = from + (to - from) * t;
    const [cx, cz] = alongX ? [p, z] : [z, p];
    parts.push(cylinder(radius * 0.92, radius, height, cx, y + 0.6, cz, color, 20));
    parts.push(box(radius * 2.6, 0.6, radius * 2.6, cx, y, cz, capital));
    parts.push(box(radius * 2.6, 0.7, radius * 2.6, cx, y + height + 0.6, cz, capital));
  }
  return parts;
}

function windowRows(length, rows, cols, base, step, size, x, z, faceZ, color, alongX = true) {
  const parts = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = -length / 2 + ((c + 0.5) * length) / cols;
      const y = base + r * step;
      if (alongX) parts.push(box(size[0], size[1], 0.25, x + p, y, z + faceZ, color, true));
      else parts.push(box(0.25, size[1], size[0], x + faceZ, y, z + p, color, true));
    }
  }
  return parts;
}

function aroundWindows(w, d, rows, cols, base, step, size, x, z, color) {
  return [
    ...windowRows(w, rows, cols, base, step, size, x, z, d / 2 + 0.1, color, true),
    ...windowRows(w, rows, cols, base, step, size, x, z, -d / 2 - 0.1, color, true),
    ...windowRows(d, rows, Math.max(1, Math.round((cols * d) / w)), base, step, size, x, z, w / 2 + 0.1, color, false),
    ...windowRows(d, rows, Math.max(1, Math.round((cols * d) / w)), base, step, size, x, z, -w / 2 - 0.1, color, false),
  ];
}

const GLASS = '#33465C';
const WARM = '#3B4A5E';
const PLASTER = '#F2EEE5';
const STONE = '#D9D3C7';
const COPPER = '#6FAE98';
const GOLD = '#E0B95A';
const BRICK = '#A9563F';
const GRANITE = '#8E8A82';
const SLATE = '#434B4F';

const LANDMARKS = [
  {
    id: 'nasinneula',
    lat: 61.50479,
    lon: 23.742659,
    build: () => [
      lathe([[11, 0], [9.5, 2], [6.2, 6], [5, 12], [4.6, 40], [4.1, 90], [3.8, 116], [5.5, 119], [9, 121.5], [12.4, 124]], 0, 0, 0, '#E6E8EB', 72),
      lathe([[12.4, 124], [12.6, 127.6]], 0, 0, 0, GLASS, 72),
      lathe([[12.6, 127.6], [12.4, 129.2], [12, 129.6]], 0, 0, 0, '#F4F5F7', 72),
      lathe([[12, 129.6], [12.2, 132.8]], 0, 0, 0, GLASS, 72),
      lathe([[12.2, 132.8], [11.8, 134.2], [8, 136.4], [3.2, 137.6], [0.1, 138]], 0, 0, 0, '#F4F5F7', 72),
      ...Array.from({ length: 6 }, (_, i) => cylinder(1.4 - i * 0.18, 1.5 - i * 0.18, 5, 0, 138 + i * 5, 0, i % 2 ? '#F4F5F7' : '#E0473C', 16)),
    ],
  },
  {
    id: 'helsinki-cathedral',
    lat: 60.170388,
    lon: 24.952124,
    build: () => [
      box(72, 2, 72, 0, 0, 0, '#CFC8BA'),
      ...Array.from({ length: 6 }, (_, i) => box(34 - i * 0.6, 0.6, 22 - i * 2, 0, 2 + i * 0.6, 36 + i * 2 - 2, '#D8D1C3')),
      box(58, 24, 26, 0, 2, 0, PLASTER),
      box(26, 24, 58, 0, 2, 0, PLASTER),
      ...[-1, 1].flatMap((s) => [
        ...columns(6, 1.1, 14, -10, 10, 2, s * 33, PLASTER),
        box(26, 2.2, 8, 0, 17, s * 33, PLASTER),
        gable(8, 28, 6.5, 0, 19.2, s * 33, PLASTER, false),
        ...columns(6, 1.1, 14, -10, 10, 2, s * 33, PLASTER, '#ECE7DC', false),
        box(8, 2.2, 26, s * 33, 17, 0, PLASTER),
        gable(8, 28, 6.5, s * 33, 19.2, 0, PLASTER, true),
      ]),
      gable(58, 26.5, 7, 0, 26, 0, '#7EB3A1', true),
      gable(58, 26.5, 7, 0, 26, 0, '#7EB3A1', false),
      cylinder(12.5, 12.5, 15, 0, 26, 0, PLASTER, 64),
      ...Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2;
        return cylinder(0.55, 0.6, 11, Math.cos(a) * 13.2, 27.5, Math.sin(a) * 13.2, PLASTER, 12);
      }),
      box(28, 1.6, 28, 0, 40, 0, PLASTER),
      dome(13.4, 0, 41.5, 0, COPPER, 1.05, 64),
      cylinder(2.2, 2.4, 4, 0, 55, 0, PLASTER, 24),
      dome(2.4, 0, 59, 0, COPPER, 1.1, 24),
      cylinder(0.25, 0.4, 3.5, 0, 61.5, 0, GOLD, 8),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [cylinder(3.8, 3.8, 6, x * 19, 26, z * 19, PLASTER, 32), dome(4.1, x * 19, 32, z * 19, COPPER, 1.1, 32), cylinder(0.15, 0.25, 2.2, x * 19, 36.4, z * 19, GOLD, 8)]),
      ...windowRows(40, 1, 6, 8, 0, [2.2, 6], 0, 0, 13.1, WARM, true),
      ...windowRows(40, 1, 6, 8, 0, [2.2, 6], 0, 0, -13.1, WARM, true),
    ],
  },
  {
    id: 'uspenski',
    lat: 60.168333,
    lon: 24.96,
    build: () => [
      box(54, 3, 30, 0, 0, 0, '#8E4535'),
      box(48, 20, 26, 0, 3, 0, BRICK),
      gable(48, 27, 7, 0, 23, 0, '#4E7D70', true),
      box(16, 10, 16, 6, 23, 0, BRICK),
      cylinder(6.5, 6.5, 6, 6, 33, 0, BRICK, 48),
      ...onion(6.2, 6, 39, 0, '#5F9C86'),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [cylinder(2.6, 2.6, 7, 6 + x * 7.5, 23, z * 7.5, BRICK, 24), ...onion(2.5, 6 + x * 7.5, 30, z * 7.5, GOLD, GOLD)]),
      box(11, 30, 11, -22, 0, 0, BRICK),
      ...onion(3.6, -22, 30, 0, '#5F9C86'),
      ...windowRows(36, 2, 7, 6, 8, [1.6, 4.5], 0, 0, 13.1, WARM, true),
      ...windowRows(36, 2, 7, 6, 8, [1.6, 4.5], 0, 0, -13.1, WARM, true),
    ],
  },
  {
    id: 'tampere-cathedral',
    lat: 61.5025,
    lon: 23.769722,
    build: () => [
      box(40, 15, 30, 4, 0, 0, GRANITE),
      gable(40, 31, 14, 4, 15, 0, SLATE, true),
      box(22, 18, 22, 14, 0, 0, GRANITE),
      pyramid(23, 9, 14, 18, 0, SLATE),
      box(12, 40, 12, -20, 0, -6, '#87837B'),
      box(12.6, 1.2, 12.6, -20, 40, -6, '#7C786F'),
      pyramid(12.6, 26, -20, 41.2, -6, SLATE),
      box(7, 26, 7, -18, 0, 12, '#87837B'),
      pyramid(7.4, 12, -18, 26, 12, SLATE),
      ...windowRows(30, 1, 5, 4, 0, [2.4, 7], 4, 0, 15.1, WARM, true),
      ...windowRows(30, 1, 5, 4, 0, [2.4, 7], 4, 0, -15.1, WARM, true),
      ...windowRows(8, 2, 2, 14, 12, [1.4, 3.6], -20, -6, 6.1, WARM, true),
    ],
  },
  {
    id: 'aleksanteri',
    lat: 61.497163,
    lon: 23.749023,
    build: () => [
      box(42, 14, 22, 0, 0, 0, BRICK),
      gable(42, 23, 10, 0, 14, 0, '#3F534D', true),
      box(22, 14, 34, 0, 0, 0, BRICK),
      gable(34, 23, 10, 0, 14, 0, '#3F534D', false),
      box(9, 32, 9, 0, 14, 0, BRICK),
      lathe([[4.8, 0], [4.8, 2], [0.2, 34]], 0, 46, 0, '#4E7266', 8),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [box(3, 20, 3, x * 19.5, 0, z * 9.5, BRICK), pyramid(3.2, 7, x * 19.5, 20, z * 9.5, '#3F534D')]),
      ...windowRows(36, 1, 6, 4, 0, [1.8, 6.5], 0, 0, 11.1, WARM, true),
      ...windowRows(36, 1, 6, 4, 0, [1.8, 6.5], 0, 0, -11.1, WARM, true),
    ],
  },
  {
    id: 'turku-cathedral',
    lat: 60.452461,
    lon: 22.278529,
    build: () => [
      box(82, 22, 32, 8, 0, 0, BRICK),
      gable(82, 33, 12, 8, 22, 0, '#7A3B2D', true),
      lathe([[16, 0], [16, 22]], 49, 0, 0, BRICK, 12),
      box(16, 60, 16, -40, 0, 0, BRICK),
      box(17, 2, 17, -40, 60, 0, '#934634'),
      lathe([[8.6, 0], [8.4, 4], [6, 12], [3, 26], [0.2, 39]], -40, 62, 0, '#4A7563', 8),
      ...windowRows(70, 1, 9, 6, 0, [2, 8], 8, 0, 16.1, WARM, true),
      ...windowRows(70, 1, 9, 6, 0, [2, 8], 8, 0, -16.1, WARM, true),
      ...windowRows(14, 2, 2, 30, 14, [1.6, 5], -40, 0, 8.1, WARM, true),
    ],
  },
  {
    id: 'turku-castle',
    lat: 60.435282,
    lon: 22.227639,
    rotation: -38,
    build: () => [
      box(118, 22, 36, 0, 0, 0, PLASTER),
      gable(118, 37, 13, 0, 22, 0, '#5A3C33', true),
      box(44, 34, 18, -6, 0, 0, PLASTER),
      gable(44, 19, 10, -6, 34, 0, '#5A3C33', true),
      ...[12, -12].flatMap((z) => [cylinder(9, 9.4, 30, 60, 0, z, PLASTER, 48), cone(10, 13, 60, 30, z, '#5A3C33', 48)]),
      ...aroundWindows(110, 36, 3, 22, 3, 6, [1.4, 2.6], 0, 0, WARM),
    ],
  },
  {
    id: 'temppeliaukio',
    lat: 60.172985,
    lon: 24.925238,
    build: () => [
      lathe([[24, 0], [23, 3], [21, 6], [20.5, 7]], 0, 0, 0, '#8D877C', 48),
      lathe([[20.5, 7], [17.5, 7.4]], 0, 0, 0, '#C9DCE6', 64),
      dome(17.5, 0, 7.4, 0, '#B57A47', 0.32, 64),
      lathe([[3, 0], [2.6, 1.4]], 0, 13, 0, '#8E5B33', 24),
    ],
  },
  {
    id: 'kallio-church',
    lat: 60.184228,
    lon: 24.949334,
    build: () => [
      box(40, 22, 26, 12, 0, 0, '#A8A49D'),
      gable(40, 27, 11, 12, 22, 0, '#5E6A6C', true),
      box(14, 52, 14, -14, 0, 0, '#A8A49D'),
      box(11, 6, 11, -14, 52, 0, '#9E9A93'),
      box(8, 4, 8, -14, 58, 0, '#9E9A93'),
      pyramid(8, 8, -14, 62, 0, '#5E6A6C'),
      ...windowRows(10, 3, 2, 22, 9, [1.4, 5], -14, 0, 7.1, WARM, true),
      ...windowRows(34, 1, 5, 6, 0, [2, 9], 12, 0, 13.1, WARM, true),
    ],
  },
  {
    id: 'kaleva-church',
    lat: 61.499135,
    lon: 23.794033,
    build: () => {
      const shape = new THREE.Shape();
      shape.moveTo(-26, 0);
      shape.bezierCurveTo(-24, 15, 24, 15, 26, 0);
      shape.bezierCurveTo(24, -15, -24, -15, -26, 0);
      const g = new THREE.ExtrudeGeometry(shape, { depth: 30, bevelEnabled: false, curveSegments: 32 }).rotateX(-Math.PI / 2);
      return [paint(g, '#EFEEE9'), ...Array.from({ length: 14 }, (_, i) => box(0.8, 26, 0.4, -20 + i * 3.1, 2, 11.2 - Math.abs(-20 + i * 3.1) * 0.05, '#4A5A6C', true))];
    },
  },
  {
    id: 'tampere-old-church',
    lat: 61.498578,
    lon: 23.761018,
    build: () => [
      box(26, 8, 14, 0, 0, 0, '#ECC86A'),
      box(14, 8, 26, 0, 0, 0, '#ECC86A'),
      gable(26, 15, 7, 0, 8, 0, '#6E4B3A', true),
      gable(26, 15, 7, 0, 8, 0, '#6E4B3A', false),
      box(4, 3, 4, 0, 15, 0, '#ECC86A'),
      pyramid(4.4, 4, 0, 18, 0, '#6E4B3A'),
      box(7, 14, 7, -24, 0, 6, '#ECC86A'),
      lathe([[4.4, 0], [4, 2], [0.2, 9]], -24, 14, 6, '#6E4B3A', 8),
      ...windowRows(20, 1, 4, 2.5, 0, [1.2, 3], 0, 0, 7.1, WARM, true),
    ],
  },
  {
    id: 'tampere-orthodox',
    lat: 61.495248,
    lon: 23.771977,
    build: () => [
      box(26, 12, 18, 0, 0, 0, '#B4553F'),
      box(10, 22, 10, -17, 0, 0, '#B4553F'),
      cylinder(3.5, 3.5, 4, 2, 12, 0, '#B4553F', 32),
      ...onion(3.4, 2, 16, 0, '#5F9C86'),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [cylinder(1.6, 1.6, 3, 2 + x * 7, 12, z * 5, '#B4553F', 16), ...onion(1.6, 2 + x * 7, 15, z * 5, '#5F9C86')]),
      ...onion(2.6, -17, 22, 0, '#5F9C86'),
      ...windowRows(20, 1, 4, 3, 0, [1.2, 4], 0, 0, 9.1, WARM, true),
    ],
  },
  {
    id: 'helsinki-station',
    lat: 60.1713,
    lon: 24.9436,
    build: () => [
      box(13, 42, 13, 0, 0, 0, '#B9BCA8'),
      box(14, 1.2, 14, 0, 34, 0, '#F2EDD6'),
      ...[[0, 6.7], [0, -6.7]].map(([x, z]) => paint(at(new THREE.CylinderGeometry(2.4, 2.4, 0.3, 32).rotateX(Math.PI / 2), x, 38, z), '#F6F1DF')),
      box(10, 5, 10, 0, 42, 0, '#A9AC98'),
      lathe([[5, 0], [4.6, 2], [2.2, 6], [0.4, 9]], 0, 47, 0, '#6FAE98', 4),
      ...windowRows(8, 4, 2, 6, 7, [1.2, 4], 0, 0, 6.6, WARM, true),
    ],
  },
  {
    id: 'puijo',
    lat: 62.9097,
    lon: 27.6558,
    build: () => [
      lathe([[7, 0], [6, 4], [5.4, 30], [5.2, 62], [11, 64], [13, 65]], 0, 0, 0, '#E6E8EB', 64),
      lathe([[13, 65], [13, 69]], 0, 0, 0, GLASS, 64),
      lathe([[13, 69], [12, 70.5], [6, 72], [0.2, 72.4]], 0, 0, 0, '#F4F5F7', 64),
      cylinder(0.4, 1, 8, 0, 72, 0, '#E0473C', 12),
    ],
  },
  {
    id: 'oulu-cathedral',
    lat: 65.014651,
    lon: 25.47577,
    build: () => [
      box(44, 20, 24, 6, 0, 0, '#EBD8A8'),
      gable(44, 25, 7, 6, 20, 0, '#7E8B87', true),
      box(12, 36, 12, -20, 0, 0, PLASTER),
      dome(6.5, -20, 36, 0, COPPER, 1.2, 40),
      cylinder(0.3, 1, 9, -20, 43, 0, GOLD, 12),
      ...columns(4, 0.9, 12, -2, 14, 0, 12.6, PLASTER),
      ...windowRows(36, 1, 6, 6, 0, [2, 7], 6, 0, 12.1, WARM, true),
    ],
  },
  {
    id: 'ristinkirkko',
    lat: 60.985635,
    lon: 25.657153,
    build: () => [
      box(48, 14, 30, 0, 0, 0, '#F2F1EC'),
      gable(48, 31, 6, 0, 14, 0, '#B8C0C8', true),
      box(6, 60, 12, -30, 0, 0, '#F2F1EC'),
      box(6.6, 1.4, 12.6, -30, 60, 0, '#B8C0C8'),
      ...windowRows(10, 4, 1, 40, 4, [0.8, 3], -30, 0, 6.1, WARM, true),
    ],
  },
  {
    id: 'jyvaskyla-city-church',
    lat: 62.240463,
    lon: 25.745052,
    build: () => [
      box(36, 14, 22, 0, 0, 0, BRICK),
      gable(36, 23, 11, 0, 14, 0, '#3F534D', true),
      box(9, 34, 9, -22, 0, 0, BRICK),
      lathe([[4.8, 0], [4.8, 2], [0.2, 26]], -22, 34, 0, '#4E7266', 8),
      ...windowRows(30, 1, 5, 4, 0, [1.8, 6], 0, 0, 11.1, WARM, true),
    ],
  },
  {
    id: 'oulu-holy-trinity',
    lat: 65.00617,
    lon: 25.458538,
    build: () => [box(22, 9, 14, 0, 0, 0, '#F1EDE2'), gable(22, 15, 5, 0, 9, 0, '#5E7F72', true), ...onion(2.8, 4, 14, 0, '#5F9C86'), box(7, 16, 7, -13, 0, 0, '#F1EDE2'), ...onion(2.2, -13, 16, 0, '#5F9C86')],
  },
  {
    id: 'turku-orthodox',
    lat: 60.452222,
    lon: 22.266111,
    build: () => [cylinder(13, 13, 14, 0, 0, 0, '#F2E6C9', 64), box(30, 10, 10, 0, 0, 0, '#F2E6C9'), ...columns(4, 0.8, 9, -5, 5, 0, 14, PLASTER), cylinder(8, 8, 5, 0, 14, 0, '#F2E6C9', 48), dome(8.6, 0, 19, 0, COPPER, 1, 48), cylinder(0.3, 1, 4, 0, 27.5, 0, GOLD, 12)],
  },
];

function noisy(source, amount, seed) {
  random = seed;
  source.deleteAttribute('normal');
  source.deleteAttribute('uv');
  const geometry = mergeVertices(source);
  const p = geometry.getAttribute('position');
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let f = cache.get(key);
    if (f === undefined) {
      f = 1 + (rand() - 0.5) * amount;
      cache.set(key, f);
    }
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function shaded(geometry, bottom, top) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.getAttribute('position');
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const a = new THREE.Color(bottom);
  const b = new THREE.Color(top);
  const colors = new Uint8Array(p.count * 4);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - min.y) / Math.max(0.01, max.y - min.y);
    c.copy(a).lerp(b, t);
    const jitter = 0.92 + rand() * 0.16;
    colors.set([Math.min(255, c.r * 255 * jitter), Math.min(255, c.g * 255 * jitter), Math.min(255, c.b * 255 * jitter), 255], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  g.deleteAttribute('uv');
  return g;
}

function leafTree() {
  random = 7;
  const blob = (r, x, y, z, seed) => shaded(at(noisy(new THREE.IcosahedronGeometry(r, 1), 0.2, seed), x, y, z), '#3F7A3A', '#8CC36B');
  return [cylinder(0.22, 0.32, 3.2, 0, 0, 0, '#7A5A41', 6), blob(2.4, 0, 4.7, 0, 11), blob(1.7, 1.2, 4.2, 0.6, 12), blob(1.5, -0.6, 6, -0.3, 14)];
}

function firTree() {
  random = 21;
  const tier = (r, h, y) => shaded(at(noisy(new THREE.ConeGeometry(r, h, 9, 1), 0.08, 31 + y), 0, y + h / 2, 0), '#22513A', '#4F8A5E');
  return [cylinder(0.18, 0.26, 2, 0, 0, 0, '#6B4E39', 6), tier(2.3, 3.6, 1.2), tier(1.7, 3.2, 3.4), tier(1.1, 2.8, 5.6), tier(0.5, 2, 7.6)];
}

function finish(parts, zUp = true) {
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  if (zUp) merged.rotateX(Math.PI / 2);
  return merged;
}

function serialize(meshes) {
  const chunks = [];
  const header = new DataView(new ArrayBuffer(8));
  header.setUint32(0, 0x31534d52, true);
  header.setUint32(4, meshes.length, true);
  chunks.push(new Uint8Array(header.buffer));
  for (const { id, lat, lon, rotation, geometry } of meshes) {
    const name = new TextEncoder().encode(id);
    const position = geometry.getAttribute('position').array;
    const normal = geometry.getAttribute('normal').array;
    const color = geometry.getAttribute('color').array;
    const count = position.length / 3;
    const meta = new DataView(new ArrayBuffer(32 + Math.ceil(name.length / 4) * 4));
    meta.setUint32(0, name.length, true);
    meta.setFloat64(4, lon, true);
    meta.setFloat64(12, lat, true);
    meta.setFloat32(20, rotation, true);
    meta.setUint32(24, count, true);
    meta.setUint32(28, 0, true);
    new Uint8Array(meta.buffer).set(name, 32);
    chunks.push(new Uint8Array(meta.buffer));
    chunks.push(new Uint8Array(new Float32Array(position).buffer));
    const packed = new Int8Array(count * 4);
    for (let i = 0; i < count; i++) packed.set([Math.round(normal[i * 3] * 127), Math.round(normal[i * 3 + 1] * 127), Math.round(normal[i * 3 + 2] * 127), 0], i * 4);
    chunks.push(new Uint8Array(packed.buffer));
    chunks.push(new Uint8Array(color.buffer, color.byteOffset, color.byteLength));
  }
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

const generated = [];
const dropped = new Set();
const handHidden = [];
if (existsSync(LANDMARKS_FILE)) {
  const entries = JSON.parse(readFileSync(LANDMARKS_FILE, 'utf8'));
  const near = (entry, lat, lon) => {
    const ring = entry.rings[0] ?? entry.parts[0]?.ring;
    if (!ring) return false;
    const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    const y = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    return Math.abs(y - lat) * 111_320 < 70 && Math.abs(x - lon) * 111_320 * Math.cos((lat * Math.PI) / 180) < 70;
  };
  const skipped = new Set();
  for (const landmark of LANDMARKS) {
    const close = entries.filter((entry) => near(entry, landmark.lat, landmark.lon));
    const detailed = close.some((entry) => entry.parts.length >= 4 || entry.kind === 'worship');
    if (detailed && !HAND_FIRST.has(landmark.id)) dropped.add(landmark.id);
    else
      for (const entry of close) {
        skipped.add(entry.id);
        handHidden.push(...hiddenIds(entry));
      }
  }
  for (const entry of entries) {
    if (skipped.has(entry.id)) continue;
    const built = landmarkMesh(entry);
    if (built) generated.push(built);
  }
} else console.warn(`no ${LANDMARKS_FILE}, building hand-made landmarks only`);

const asGeometry = (mesh) => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.positions), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(mesh.normals), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(mesh.colors), 4, true));
  return geometry;
};

const meshes = [
  ...LANDMARKS.filter((landmark) => !dropped.has(landmark.id)).map((landmark) => ({ id: landmark.id, lat: landmark.lat, lon: landmark.lon, rotation: landmark.rotation ?? 0, geometry: finish(landmark.build()) })),
  { id: 'tree-leaf', lat: 0, lon: 0, rotation: 0, geometry: finish(leafTree()) },
  { id: 'tree-fir', lat: 0, lon: 0, rotation: 0, geometry: finish(firTree()) },
  ...Object.entries(VEHICLE_MODELS).map(([name, build]) => ({ id: `vehicle-${name}`, lat: 0, lon: 0, rotation: 0, geometry: finish(build()) })),
];
const bytes = serialize(meshes);
for (const file of OUTPUTS) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
for (const mesh of meshes) console.log(mesh.id, mesh.geometry.getAttribute('position').count);
console.log(`models.bin ${(bytes.length / 1024 / 1024).toFixed(2)} MB, replaced by OSM: ${[...dropped].join(', ') || 'none'}`);

const cells = new Map();
for (const item of generated) {
  const key = `${(Math.floor(item.lat / CELL_LAT) * CELL_LAT).toFixed(1)}_${Math.floor(item.lon / CELL_LON) * CELL_LON}`;
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key).push(item);
}
let total = 0;
let packed = 0;
for (const dir of CELL_DIRS) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}
const blocksOf = (items) => {
  const blocks = new Map();
  for (const item of items) {
    const key = `${Math.floor(item.lat / BLOCK_LAT)}_${Math.floor(item.lon / BLOCK_LON)}`;
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push(item);
  }
  return [...blocks.entries()].map(([key, group]) => {
    const [row, col] = key.split('_').map(Number);
    const lat = (row + 0.5) * BLOCK_LAT;
    const lon = (col + 0.5) * BLOCK_LON;
    const lonMetre = 111_320 * Math.cos((lat * Math.PI) / 180);
    const positions = [];
    const normals = [];
    const colors = [];
    for (const item of group) {
      const dx = (item.lon - lon) * lonMetre;
      const dy = (item.lat - lat) * 111_320;
      const p = item.mesh.positions;
      for (let i = 0; i < p.length; i += 3) positions.push(p[i] + dx, p[i + 1] + dy, p[i + 2]);
      for (const value of item.mesh.normals) normals.push(value);
      for (const value of item.mesh.colors) colors.push(value);
    }
    return { id: `block-${key}`, lat, lon, rotation: 0, geometry: asGeometry({ positions, normals, colors }) };
  });
};
for (const [key, items] of cells) {
  const data = serialize(blocksOf(items));
  const zipped = gzipSync(data, { level: 9 });
  total += data.length;
  packed += zipped.length;
  writeFileSync(join(CELL_DIRS[0], `${key}.bin.gz`), zipped);
  writeFileSync(join(CELL_DIRS[1], `${key}.bin`), data);
}
const index = JSON.stringify({ cellLat: CELL_LAT, cellLon: CELL_LON, cells: [...cells.keys()].sort() });
for (const dir of CELL_DIRS) writeFileSync(join(dir, 'index.json'), index);
const hidden = [...new Set([...generated.flatMap((item) => item.hide), ...handHidden])].sort((a, b) => a - b);
writeFileSync(HIDDEN_FILE, `export const HIDDEN_BUILDINGS: number[] = ${JSON.stringify(hidden)};
`);
const kinds = generated.reduce((acc, item) => ({ ...acc, [item.kind]: (acc[item.kind] ?? 0) + 1 }), {});
console.log(`landmark cells ${cells.size}, ${generated.length} models ${JSON.stringify(kinds)}, ${(total / 1024 / 1024).toFixed(1)} MB (${(packed / 1024 / 1024).toFixed(1)} MB gzipped), hidden buildings ${hidden.length}`);
