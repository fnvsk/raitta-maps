import { writeFileSync } from 'node:fs';
import { scanPbf } from './osm-pbf.mjs';

const [, , input, output = 'landmarks-osm.json'] = process.argv;
if (!input) {
  console.error('usage: node scripts/extract-osm-landmarks.mjs <finland.osm.pbf> [landmarks-osm.json]');
  process.exit(1);
}

const WORSHIP_BUILDINGS = new Set(['church', 'cathedral', 'chapel', 'temple', 'mosque', 'synagogue', 'basilica']);
const KEPT = [
  'name',
  'name:fi',
  'name:sv',
  'building',
  'building:part',
  'amenity',
  'religion',
  'denomination',
  'height',
  'min_height',
  'building:levels',
  'building:min_level',
  'roof:shape',
  'roof:height',
  'roof:levels',
  'roof:colour',
  'roof:material',
  'roof:direction',
  'roof:orientation',
  'building:colour',
  'building:material',
  'man_made',
  'tower:type',
  'historic',
  'tourism',
  'wikidata',
];
const NOTABLE_BUILDINGS = new Set(['castle', 'palace', 'train_station', 'tower', 'water_tower', 'lighthouse', 'windmill', 'fortress', 'manor', 'grandstand']);
const NOTABLE_AMENITY = new Set(['townhall', 'theatre', 'arts_centre', 'library', 'concert_hall', 'courthouse', 'university']);
const NOTABLE_MAN_MADE = new Set(['tower', 'water_tower', 'lighthouse', 'windmill', 'observatory']);
const FLAT = new Set([undefined, 'flat']);

const worship = (tags) =>
  !!tags &&
  ((tags.building && WORSHIP_BUILDINGS.has(tags.building)) ||
    (tags.amenity === 'place_of_worship' && tags.building && tags.building !== 'no') ||
    tags.building === 'bell_tower' ||
    (tags.man_made === 'tower' && tags['tower:type'] === 'bell_tower' && tags.building));
const part = (tags) => !!tags && tags['building:part'] && tags['building:part'] !== 'no';
const notable = (tags) =>
  !!tags &&
  !!tags.building &&
  tags.building !== 'no' &&
  (NOTABLE_BUILDINGS.has(tags.building) ||
    NOTABLE_AMENITY.has(tags.amenity) ||
    NOTABLE_MAN_MADE.has(tags.man_made) ||
    tags.tourism === 'attraction' ||
    tags.tourism === 'museum' ||
    !!tags.historic ||
    !!tags.wikidata ||
    !FLAT.has(tags['roof:shape']) && (tags.amenity || tags.tourism || tags.historic));
const keep = (tags) => Object.fromEntries(KEPT.filter((key) => key in tags).map((key) => [key, tags[key]]));

const churchWays = [];
const partWays = [];
const relations = [];
const memberWays = new Set();
const started = Date.now();
const log = (text) => console.log(`${((Date.now() - started) / 1000).toFixed(0)}s ${text}`);

scanPbf(input, {
  way(id, refs, tags) {
    if (worship(tags)) churchWays.push({ id, refs, tags: keep(tags), kind: 'worship' });
    else if (part(tags)) partWays.push({ id, refs, tags: keep(tags) });
    else if (notable(tags)) churchWays.push({ id, refs, tags: keep(tags), kind: 'notable' });
  },
  relation(id, members, tags) {
    if (!tags || tags.type !== 'multipolygon' || (!worship(tags) && !part(tags) && !notable(tags))) return;
    const outer = members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.ref);
    if (!outer.length) return;
    relations.push({ id, outer, tags: keep(tags), isPart: part(tags) && !worship(tags), kind: worship(tags) ? 'worship' : 'notable' });
    for (const ref of outer) memberWays.add(ref);
  },
});
log(`ways ${churchWays.length} churches, ${partWays.length} parts, ${relations.length} relations`);

const partNodes = new Set();
for (const way of partWays) for (const ref of way.refs) partNodes.add(ref);
const taken = new Set(churchWays.map((way) => way.id));
const outlineWays = [];
scanPbf(input, {
  way(id, refs, tags) {
    if (!tags?.building || tags.building === 'no' || part(tags) || taken.has(id)) return;
    let shared = 0;
    for (const ref of refs) if (partNodes.has(ref) && ++shared >= 2) break;
    if (shared >= 2) outlineWays.push({ id, refs });
  },
});
log(`outlines sharing nodes with parts ${outlineWays.length}`);

const memberRefs = new Map();
if (memberWays.size) {
  scanPbf(input, {
    way(id, refs) {
      if (memberWays.has(id)) memberRefs.set(id, refs);
    },
  });
}
log(`member ways ${memberRefs.size}`);

const needed = new Set();
for (const way of [...churchWays, ...partWays, ...outlineWays]) for (const ref of way.refs) needed.add(ref);
for (const refs of memberRefs.values()) for (const ref of refs) needed.add(ref);
const coords = new Map();
scanPbf(input, {
  node(id, lat, lon) {
    if (needed.has(id)) coords.set(id, [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7]);
  },
});
log(`nodes ${coords.size}/${needed.size}`);

const ringOf = (refs) => {
  const ring = refs.map((ref) => coords.get(ref)).filter(Boolean);
  return ring.length >= 4 && refs[0] === refs[refs.length - 1] ? ring : null;
};

function assemble(wayIds) {
  const pieces = wayIds.map((id) => memberRefs.get(id)).filter((refs) => refs?.length > 1).map((refs) => [...refs]);
  const rings = [];
  while (pieces.length) {
    let current = pieces.shift();
    let grown = true;
    while (current[0] !== current[current.length - 1] && grown) {
      grown = false;
      for (let i = 0; i < pieces.length; i++) {
        const piece = pieces[i];
        const end = current[current.length - 1];
        if (piece[0] === end) current = current.concat(piece.slice(1));
        else if (piece[piece.length - 1] === end) current = current.concat([...piece].reverse().slice(1));
        else continue;
        pieces.splice(i, 1);
        grown = true;
        break;
      }
    }
    const ring = ringOf(current);
    if (ring) rings.push(ring);
  }
  return rings;
}

const area = (ring) => {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return sum / 2;
};
const centroid = (ring) => {
  let x = 0;
  let y = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    x += ring[i][0];
    y += ring[i][1];
  }
  return [x / (ring.length - 1), y / (ring.length - 1)];
};
const inside = ([x, y], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

const churches = [];
for (const way of churchWays) {
  const ring = ringOf(way.refs);
  if (ring) churches.push({ id: `w${way.id}`, kind: way.kind, tags: way.tags, rings: [ring] });
}
const parts = [];
for (const way of partWays) {
  const ring = ringOf(way.refs);
  if (ring) parts.push({ id: `w${way.id}`, tags: way.tags, ring });
}
for (const relation of relations) {
  const rings = assemble(relation.outer);
  if (!rings.length) continue;
  if (relation.isPart) for (const ring of rings) parts.push({ id: `r${relation.id}`, tags: relation.tags, ring });
  else churches.push({ id: `r${relation.id}`, kind: relation.kind, tags: relation.tags, rings });
}

const CELL = 0.01;
const grid = new Map();
churches.forEach((church, index) => {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of church.rings) for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  church.bbox = [minX, minY, maxX, maxY];
  church.parts = [];
  for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
    for (let gy = Math.floor(minY / CELL); gy <= Math.floor(maxY / CELL); gy++) {
      const key = `${gx},${gy}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(index);
    }
  }
});
let attached = 0;
const loose = [];
for (const item of parts) {
  const point = centroid(item.ring);
  const candidates = grid.get(`${Math.floor(point[0] / CELL)},${Math.floor(point[1] / CELL)}`) ?? [];
  const owner = candidates.map((index) => churches[index]).find((church) => church.rings.some((ring) => inside(point, ring)));
  if (!owner) {
    loose.push(item);
    continue;
  }
  owner.parts.push({ id: item.id, tags: item.tags, ring: item.ring });
  attached++;
}

const parent = loose.map((_, i) => i);
const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const boxes = loose.map((item) => {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of item.ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX - 1e-5, minY - 1e-5, maxX + 1e-5, maxY + 1e-5];
});
const looseGrid = new Map();
boxes.forEach((box, i) => {
  for (let gx = Math.floor(box[0] / CELL); gx <= Math.floor(box[2] / CELL); gx++) {
    for (let gy = Math.floor(box[1] / CELL); gy <= Math.floor(box[3] / CELL); gy++) {
      const key = `${gx},${gy}`;
      for (const j of looseGrid.get(key) ?? []) {
        const other = boxes[j];
        if (box[0] <= other[2] && other[0] <= box[2] && box[1] <= other[3] && other[1] <= box[3]) parent[find(i)] = find(j);
      }
      if (!looseGrid.has(key)) looseGrid.set(key, []);
      looseGrid.get(key).push(i);
    }
  }
});
const groups = new Map();
loose.forEach((item, i) => {
  const root = find(i);
  if (!groups.has(root)) groups.set(root, []);
  groups.get(root).push(item);
});
const SHAPED = new Set(['dome', 'onion', 'pyramidal', 'cone', 'spire', 'gabled', 'hipped', 'round', 'gambrel', 'mansard', 'half-hipped', 'skillion']);
let grouped = 0;
const shapedGroups = [];
for (const members of groups.values()) {
  if (!members.some((item) => SHAPED.has(item.tags['roof:shape']))) continue;
  grouped++;
  const entry = { id: members[0].id, kind: 'parts', tags: {}, rings: [], outlines: [], parts: members.map((item) => ({ id: item.id, tags: item.tags, ring: item.ring })) };
  entry.bbox = members.reduce((box, item) => {
    for (const [x, y] of item.ring) box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    return box;
  }, [Infinity, Infinity, -Infinity, -Infinity]);
  shapedGroups.push(entry);
  churches.push(entry);
}
const groupGrid = new Map();
shapedGroups.forEach((entry, index) => {
  const key = `${Math.floor(entry.bbox[0] / CELL)},${Math.floor(entry.bbox[1] / CELL)}`;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const near = `${Number(key.split(',')[0]) + dx},${Number(key.split(',')[1]) + dy}`;
    if (!groupGrid.has(near)) groupGrid.set(near, []);
    groupGrid.get(near).push(index);
  }
});
let outlined = 0;
for (const way of outlineWays) {
  const ring = ringOf(way.refs);
  if (!ring) continue;
  const [x, y] = centroid(ring);
  const owner = (groupGrid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []).map((index) => shapedGroups[index]).find((entry) => x >= entry.bbox[0] - 1e-4 && x <= entry.bbox[2] + 1e-4 && y >= entry.bbox[1] - 1e-4 && y <= entry.bbox[3] + 1e-4);
  if (!owner) continue;
  owner.outlines.push(`w${way.id}`);
  outlined++;
}
log(`outlines matched to part groups ${outlined}`);

const out = churches
  .filter((church) => church.parts.length || (church.rings.some((ring) => Math.abs(area(ring)) > 1e-9) && (church.kind === 'worship' || !FLAT.has(church.tags['roof:shape']))))
  .map(({ id, kind, tags, rings, parts: own, outlines }) => ({ id, kind, tags, rings, parts: own, ...(outlines?.length ? { outlines } : {}) }));
const footprints = out.map((entry) => (entry.rings.length ? entry.rings : entry.parts.map((item) => item.ring)));
const coverGrid = new Map();
const PAD = 0.0004;
footprints.forEach((rings, index) => {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  for (let gx = Math.floor((minX - PAD) / CELL); gx <= Math.floor((maxX + PAD) / CELL); gx++) {
    for (let gy = Math.floor((minY - PAD) / CELL); gy <= Math.floor((maxY + PAD) / CELL); gy++) {
      const key = `${gx},${gy}`;
      if (!coverGrid.has(key)) coverGrid.set(key, []);
      coverGrid.get(key).push(index);
    }
  }
});
const nearNodes = new Map();
scanPbf(input, {
  node(id, lat, lon) {
    if (coverGrid.has(`${Math.floor(lon / CELL)},${Math.floor(lat / CELL)}`)) nearNodes.set(id, [lon, lat]);
  },
});
log(`nodes near models ${nearNodes.size}`);
const known = new Set(out.flatMap((entry) => [entry.id, ...entry.parts.map((item) => item.id), ...(entry.outlines ?? [])]));
let covered = 0;
scanPbf(input, {
  way(id, refs, tags) {
    if (!tags || (!tags.building && !tags['building:part']) || known.has(`w${id}`)) return;
    const ring = refs.map((ref) => nearNodes.get(ref));
    if (ring.some((point) => !point) || ring.length < 4) return;
    const center = centroid(ring);
    const candidates = coverGrid.get(`${Math.floor(center[0] / CELL)},${Math.floor(center[1] / CELL)}`) ?? [];
    for (const index of candidates) {
      const rings = footprints[index];
      const hits = ring.slice(0, -1).filter((point) => rings.some((r) => inside(point, r))).length;
      if (rings.some((r) => inside(center, r)) || hits >= (ring.length - 1) * 0.6) {
        (out[index].covers ??= []).push(`${tags.height || tags['building:levels'] || tags.min_height ? '+' : ''}w${id}`);
        covered++;
        break;
      }
    }
  },
});
log(`buildings under models ${covered}`);
writeFileSync(output, JSON.stringify(out));
const count = (kind) => out.filter((c) => c.kind === kind).length;
log(`wrote ${out.length}: worship ${count('worship')}, notable ${count('notable')}, part groups ${grouped}; ${attached} parts attached`);
