import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PbfReader } from 'pbf';

function readExact(fd, length, position) {
  const buffer = Buffer.allocUnsafe(length);
  let done = 0;
  while (done < length) {
    const read = readSync(fd, buffer, done, length - done, position + done);
    if (!read) throw new Error('unexpected end of file');
    done += read;
  }
  return buffer;
}

function blobData(bytes) {
  const blob = new PbfReader(bytes).readFields((tag, out, pbf) => {
    if (tag === 1) out.raw = pbf.readBytes();
    else if (tag === 2) out.size = pbf.readVarint();
    else if (tag === 3) out.zlib = pbf.readBytes();
  }, {});
  if (blob.raw) return blob.raw;
  if (blob.zlib) return inflateSync(blob.zlib);
  throw new Error('unsupported blob compression');
}

function tagsOf(keys, values, strings) {
  if (!keys.length) return null;
  const tags = {};
  for (let i = 0; i < keys.length; i++) tags[strings[keys[i]]] = strings[values[i]];
  return tags;
}

function readBlock(data, handlers) {
  const pbf = new PbfReader(data);
  const strings = [];
  const groups = [];
  let granularity = 100;
  let latOffset = 0;
  let lonOffset = 0;
  pbf.readFields((tag, _, reader) => {
    if (tag === 1) {
      reader.readFields((t, __, r) => {
        if (t === 1) strings.push(r.readString());
      }, null, reader.readVarint() + reader.pos);
    } else if (tag === 2) groups.push(reader.readBytes());
    else if (tag === 17) granularity = reader.readVarint();
    else if (tag === 19) latOffset = reader.readVarint(true);
    else if (tag === 20) lonOffset = reader.readVarint(true);
  }, null);
  const scale = granularity * 1e-9;
  for (const group of groups) {
    new PbfReader(group).readFields((tag, _, reader) => {
      if (tag === 2 && handlers.node) {
        const dense = reader.readFields((t, out, r) => {
          if (t === 1) r.readPackedSVarint(out.ids);
          else if (t === 8) r.readPackedSVarint(out.lats);
          else if (t === 9) r.readPackedSVarint(out.lons);
          else if (t === 10) r.readPackedVarint(out.keys);
        }, { ids: [], lats: [], lons: [], keys: [] }, reader.readVarint() + reader.pos);
        let id = 0;
        let lat = 0;
        let lon = 0;
        let k = 0;
        for (let i = 0; i < dense.ids.length; i++) {
          id += dense.ids[i];
          lat += dense.lats[i];
          lon += dense.lons[i];
          let tags = null;
          if (dense.keys.length) {
            while (k < dense.keys.length && dense.keys[k] !== 0) {
              tags ??= {};
              tags[strings[dense.keys[k]]] = strings[dense.keys[k + 1]];
              k += 2;
            }
            k++;
          }
          handlers.node(id, latOffset * 1e-9 + lat * scale, lonOffset * 1e-9 + lon * scale, tags);
        }
      } else if (tag === 3 && handlers.way) {
        const way = reader.readFields((t, out, r) => {
          if (t === 1) out.id = r.readVarint();
          else if (t === 2) r.readPackedVarint(out.keys);
          else if (t === 3) r.readPackedVarint(out.values);
          else if (t === 8) r.readPackedSVarint(out.refs);
        }, { id: 0, keys: [], values: [], refs: [] }, reader.readVarint() + reader.pos);
        let ref = 0;
        for (let i = 0; i < way.refs.length; i++) way.refs[i] = ref += way.refs[i];
        handlers.way(way.id, way.refs, tagsOf(way.keys, way.values, strings));
      } else if (tag === 4 && handlers.relation) {
        const relation = reader.readFields((t, out, r) => {
          if (t === 1) out.id = r.readVarint();
          else if (t === 2) r.readPackedVarint(out.keys);
          else if (t === 3) r.readPackedVarint(out.values);
          else if (t === 8) r.readPackedVarint(out.roles);
          else if (t === 9) r.readPackedSVarint(out.ids);
          else if (t === 10) r.readPackedVarint(out.types);
        }, { id: 0, keys: [], values: [], roles: [], ids: [], types: [] }, reader.readVarint() + reader.pos);
        let member = 0;
        const members = relation.ids.map((delta, i) => ({ ref: (member += delta), type: ['node', 'way', 'relation'][relation.types[i]], role: strings[relation.roles[i]] }));
        handlers.relation(relation.id, members, tagsOf(relation.keys, relation.values, strings));
      }
    }, null);
  }
}

export function scanPbf(file, handlers) {
  const fd = openSync(file, 'r');
  const size = statSync(file).size;
  let position = 0;
  try {
    while (position < size) {
      const headerLength = readExact(fd, 4, position).readUInt32BE(0);
      position += 4;
      const header = new PbfReader(readExact(fd, headerLength, position)).readFields((tag, out, pbf) => {
        if (tag === 1) out.type = pbf.readString();
        else if (tag === 3) out.size = pbf.readVarint();
      }, { type: '', size: 0 });
      position += headerLength;
      const blob = readExact(fd, header.size, position);
      position += header.size;
      if (header.type === 'OSMData') readBlock(blobData(blob), handlers);
    }
  } finally {
    closeSync(fd);
  }
}
