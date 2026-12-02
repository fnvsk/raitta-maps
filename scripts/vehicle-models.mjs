import * as THREE from 'three';

const FLAGS = { glass: 1, light: 64, livery: 128 };

function paint(geometry, color, flag = null) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const c = new THREE.Color(color);
  const count = g.getAttribute('position').count;
  const colors = new Uint8Array(count * 4);
  const alpha = flag ? FLAGS[flag] : 255;
  for (let i = 0; i < count; i++) colors.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), alpha], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  g.deleteAttribute('uv');
  return g;
}

const box = (w, h, d, x, y, z, color, flag) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), color, flag);

const WHITE = '#F7F8FA';
const LIVERY = '#FFFFFF';
const GLASS = '#1F2B3A';
const DARK = '#232931';
const TYRE = '#191C22';
const HUB = '#C3C9D1';
const ROOF = '#E4E8EE';
const GREY = '#AEB6C1';
const BELLOWS = '#2B3038';
const HEAD = '#FFF3C4';
const TAIL = '#FF3B30';
const SIGN = '#FFB020';

function hull(length, width, bottom, top, color, { front = 0.2, rear = 0.2, radius = 0.4, z = 0, flag = null } = {}) {
  const half = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half + 0.15, bottom);
  shape.lineTo(half - 0.15, bottom);
  shape.quadraticCurveTo(half, bottom, half, bottom + 0.2);
  shape.lineTo(half, bottom + 0.75);
  shape.lineTo(half - front, top - radius);
  shape.quadraticCurveTo(half - front, top, half - front - radius, top);
  shape.lineTo(-half + rear + radius, top);
  shape.quadraticCurveTo(-half + rear, top, -half + rear, top - radius);
  shape.lineTo(-half, bottom + 0.75);
  shape.lineTo(-half, bottom + 0.2);
  shape.quadraticCurveTo(-half, bottom, -half + 0.15, bottom);
  const bevel = 0.12;
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8 });
  geometry.translate(0, 0, -(width - bevel * 2) / 2).rotateY(Math.PI / 2).translate(0, 0, z);
  geometry.computeVertexNormals();
  return paint(geometry, color, flag);
}

function band(length, width, from, to, z, color, flag, inset = 0) {
  return [-1, 1].map((side) => box(0.04, to - from, length - inset, side * (width / 2 + 0.015), from, z, color, flag));
}

function windows(length, width, from, to, z, pitch, color = GLASS) {
  const parts = [];
  const count = Math.max(1, Math.floor(length / pitch));
  const step = length / count;
  for (let i = 0; i < count; i++) {
    const at = z - length / 2 + (i + 0.5) * step;
    for (const side of [-1, 1]) parts.push(box(0.05, to - from, step - 0.22, side * (width / 2 + 0.03), from, at, color, 'glass'));
  }
  return parts;
}

function doors(width, from, to, positions, color = '#2E3946') {
  return positions.flatMap((z) => [-1, 1].map((side) => box(0.06, to - from, 1.25, side * (width / 2 + 0.035), from, z, color, 'glass')));
}

function screen(width, height, bottom, z, lean, end) {
  const pane = new THREE.BoxGeometry(width, height, 0.06).rotateX(end * lean);
  return paint(pane.translate(0, bottom + height / 2, z), GLASS, 'glass');
}

function wheel(x, z, radius, width = 0.34) {
  return [
    paint(new THREE.CylinderGeometry(radius, radius, width, 18).rotateZ(Math.PI / 2).translate(x, radius, z), TYRE),
    paint(new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.02, 12).rotateZ(Math.PI / 2).translate(x, radius, z), HUB),
  ];
}

const axle = (width, z, radius) => [-1, 1].flatMap((side) => wheel(side * (width / 2 - 0.12), z, radius));

const lamps = (width, z, y, color, end) => [-1, 1].map((side) => box(0.42, 0.2, 0.06, side * (width / 2 - 0.42), y, z + end * 0.02, color, 'light'));

function mirror(width, z, side) {
  return [box(0.08, 0.08, 0.5, side * (width / 2 + 0.25), 2.25, z - 0.15, DARK), box(0.06, 0.42, 0.22, side * (width / 2 + 0.48), 1.95, z - 0.35, DARK)];
}

function pantograph(y, z) {
  const arm = (angle, lift, along) => paint(new THREE.BoxGeometry(0.08, 0.08, 1.5).rotateX(angle).translate(0, y + lift, z + along), '#3A414C');
  return [box(1.0, 0.18, 1.3, 0, y, z, '#4A525E'), arm(-0.75, 0.55, -0.25), arm(0.75, 1.1, -0.25), box(1.6, 0.06, 0.12, 0, y + 1.6, z - 0.25, '#3A414C')];
}

function rounded(w, h, d, x, y, z, color, flag, radius = 0.25) {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hd = d / 2;
  const r = Math.min(radius, hw, hd);
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  const bevel = Math.min(0.08, h / 3);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
  geometry.rotateX(-Math.PI / 2).translate(x, y + bevel, z);
  geometry.computeVertexNormals();
  return paint(geometry, color, flag);
}

function arches(width, z, radius) {
  return [-1, 1].map((side) => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, radius, 0, Math.PI, false);
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape, 12).rotateY(side * Math.PI / 2).translate(side * (width / 2 + 0.02), radius * 0.92, z);
    return paint(geometry, '#15181D');
  });
}

function sideStripe(length, width, from, to, z, color, flag) {
  return band(length, width, from, to, z, color, flag);
}

function bus() {
  const W = 2.55;
  const L = 12;
  const front = -L / 2;
  return [
    hull(L, W, 0.32, 3.05, LIVERY, { front: 0.32, rear: 0.12, radius: 0.5, flag: 'livery' }),
    ...sideStripe(L - 0.3, W, 0.32, 0.62, 0, DARK),
    box(W - 0.2, 0.3, 0.06, 0, 0.32, front - 0.02, DARK),
    box(W - 0.2, 0.3, 0.06, 0, 0.32, -front + 0.02, DARK),
    ...sideStripe(L - 1.0, W, 2.5, 2.8, 0.25, WHITE),
    ...windows(L - 2.4, W, 1.12, 2.42, 0.75, 1.7),
    ...doors(W, 0.45, 2.45, [front + 1.25, -0.4, 3.9]).filter((_, i) => i % 2 === 1),
    screen(W - 0.28, 1.85, 0.98, front + 0.03, 0.12, -1),
    screen(W - 0.5, 1.0, 1.65, -front - 0.03, 0.06, 1),
    box(1.8, 0.26, 0.05, 0, 2.8, front + 0.01, SIGN, 'light'),
    rounded(W - 0.35, 0.06, L - 0.9, 0, 3.0, 0.25, LIVERY, 'livery', 0.4),
    rounded(1.7, 0.32, 3.4, 0, 3.02, 1.5, WHITE, null, 0.35),
    rounded(1.3, 0.2, 1.6, 0, 3.02, -3.4, '#DCE1E7', null, 0.3),
    ...arches(W, front + 2.7, 0.62),
    ...arches(W, -front - 3.0, 0.62),
    ...axle(W, front + 2.7, 0.5),
    ...axle(W, -front - 3.0, 0.5),
    ...lamps(W, front, 0.72, HEAD, -1),
    ...lamps(W, -front, 0.8, TAIL, 1),
    ...mirror(W, front, -1),
    ...mirror(W, front, 1),
  ];
}

function tram() {
  const W = 2.4;
  const SECTION = 9.6;
  const GAP = 0.9;
  const zs = [-(SECTION + GAP), 0, SECTION + GAP];
  const end = SECTION * 1.5 + GAP;
  return [
    ...zs.flatMap((z, i) => {
      const nose = i === 0 ? 0.6 : i === 2 ? -0.6 : 0;
      return [
        hull(SECTION, W, 0.3, 3.4, LIVERY, { z, front: i === 0 ? 0.9 : 0.05, rear: i === 2 ? 0.9 : 0.05, radius: 0.55, flag: 'livery' }),
        ...sideStripe(SECTION - (i === 1 ? 0.2 : 1.0), W, 0.3, 0.55, z + nose, DARK),
        ...sideStripe(SECTION - (i === 1 ? 0.2 : 1.8), W, 2.62, 2.95, z + nose, WHITE),
        ...windows(SECTION - 2.2, W, 1.05, 2.55, z + nose * 0.4, 1.5),
        ...doors(W, 0.35, 2.55, [z + SECTION / 2 - 1.3]),
        rounded(W - 0.45, 0.06, SECTION - 1.0, 0, 3.36, z, LIVERY, 'livery', 0.4),
        rounded(1.4, 0.34, 2.6, 0, 3.4, z - 2.4, '#DCE1E7', null, 0.3),
      ];
    }),
    ...[-1, 1].map((side) => box(W - 0.3, 2.8, GAP + 0.2, 0, 0.45, side * (SECTION + GAP) / 2, BELLOWS)),
    ...pantograph(3.45, 0.8),
    screen(W - 0.36, 2.1, 0.95, -end + 0.16, 0.34, -1),
    screen(W - 0.36, 2.1, 0.95, end - 0.16, 0.34, 1),
    box(1.5, 0.26, 0.05, 0, 3.02, -end + 0.6, SIGN, 'light'),
    box(1.5, 0.26, 0.05, 0, 3.02, end - 0.6, SIGN, 'light'),
    ...lamps(W, -end, 0.68, HEAD, -1),
    ...lamps(W, end, 0.68, TAIL, 1),
  ];
}

function metro() {
  const W = 3.2;
  const CAR = 22;
  const GAP = 0.8;
  const zs = [-(CAR + GAP) / 2, (CAR + GAP) / 2];
  const end = CAR + GAP / 2;
  return [
    ...zs.flatMap((z, i) => [
      hull(CAR, W, 0.4, 3.75, LIVERY, { z, front: i === 0 ? 0.45 : 0.05, rear: i === 1 ? 0.45 : 0.05, radius: 0.6, flag: 'livery' }),
      ...sideStripe(CAR - 0.4, W, 0.4, 0.75, z, DARK),
      ...sideStripe(CAR - 0.8, W, 3.0, 3.3, z, '#F2F3F5'),
      ...windows(CAR - 2.4, W, 1.55, 2.85, z, 2.05),
      ...doors(W, 0.55, 2.9, [z - 7, z, z + 7]),
      rounded(W - 0.5, 0.06, CAR - 0.8, 0, 3.7, z, '#C9CED6', null, 0.5),
      rounded(1.8, 0.3, 3.2, 0, 3.74, z + 4, '#E4E7EC', null, 0.35),
    ]),
    box(W - 0.3, 3.0, GAP + 0.2, 0, 0.55, 0, BELLOWS),
    screen(W - 0.45, 1.7, 1.5, -end + 0.06, 0.2, -1),
    screen(W - 0.45, 1.7, 1.5, end - 0.06, 0.2, 1),
    ...lamps(W, -end, 1.05, HEAD, -1),
    ...lamps(W, end, 1.05, TAIL, 1),
  ];
}

function train() {
  const W = 3.2;
  const CAR = 18.6;
  const zs = [-19, 0, 19];
  const end = 19 + CAR / 2;
  return [
    ...zs.flatMap((z, i) => {
      const nose = i === 0 ? 1.4 : i === 2 ? -1.4 : 0;
      return [
        hull(CAR, W, 0.55, 4.3, WHITE, { z, front: i === 0 ? 2.8 : 0.05, rear: i === 2 ? 2.8 : 0.05, radius: 0.8 }),
        ...sideStripe(CAR - (i === 1 ? 0.3 : 3.0), W, 0.55, 1.7, z + nose, LIVERY, 'livery'),
        ...sideStripe(CAR - (i === 1 ? 0.3 : 3.6), W, 0.55, 0.8, z + nose, DARK),
        ...windows(CAR - (i === 1 ? 2.6 : 6), W, 2.0, 3.25, z + nose, 1.85),
        ...[z + (i === 0 ? 6.5 : -6.5)].flatMap((at) => [-1, 1].map((side) => box(0.06, 2.75, 1.35, side * (W / 2 + 0.04), 0.6, at, LIVERY, 'livery'))),
        rounded(W - 0.6, 0.06, CAR - 3.0, 0, 4.26, z, '#C9CED6', null, 0.5),
      ];
    }),
    box(1.6, 1.2, 0.08, 0, 0.75, -end + 0.35, LIVERY, 'livery'),
    box(1.6, 1.2, 0.08, 0, 0.75, end - 0.35, LIVERY, 'livery'),
    ...[-1, 1].map((side) => box(W - 0.35, 3.3, 0.8, 0, 0.75, side * 9.5, BELLOWS)),
    ...pantograph(4.32, 6),
    screen(W - 0.6, 1.5, 2.4, -end + 1.3, 1.0, -1),
    screen(W - 0.6, 1.5, 2.4, end - 1.3, 1.0, 1),
    ...lamps(W, -end + 0.05, 1.25, HEAD, -1),
    ...lamps(W, end - 0.05, 1.25, TAIL, 1),
  ];
}

function ferry() {
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-5, -15);
  hullShape.lineTo(5, -15);
  hullShape.lineTo(5, 10);
  hullShape.quadraticCurveTo(4.6, 14.5, 0, 16);
  hullShape.quadraticCurveTo(-4.6, 14.5, -5, 10);
  hullShape.closePath();
  const body = new THREE.ExtrudeGeometry(hullShape, { depth: 2.4, bevelEnabled: true, bevelSize: 0.15, bevelThickness: 0.15, bevelSegments: 2, curveSegments: 10 }).rotateX(-Math.PI / 2);
  body.scale(1, 1, -1);
  return [
    paint(body, WHITE),
    box(9.8, 0.5, 30.6, 0, 0, -0.2, LIVERY, 'livery'),
    box(8, 2.6, 18, 0, 2.6, 2, '#F2F4F7'),
    box(8.06, 1.1, 17, 0, 3.3, 2, GLASS, 'glass'),
    box(4.4, 2.4, 5.6, 0, 5.2, -2, '#F2F4F7'),
    box(4.46, 0.9, 5.2, 0, 6.0, -2, GLASS, 'glass'),
    paint(new THREE.CylinderGeometry(0.8, 0.9, 2.6, 16).translate(0, 8.9, 3), DARK),
  ];
}

export const VEHICLE_MODELS = { bus, tram, metro, train, ferry };
