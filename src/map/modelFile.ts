export interface ModelMesh {
  id: string;
  lon: number;
  lat: number;
  rotation: number;
  count: number;
  positions: Float32Array;
  normals: Int8Array;
  colors: Uint8Array;
}

export function parseModels(buffer: ArrayBuffer): ModelMesh[] {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8 || view.getUint32(0, true) !== 0x31534d52) return [];
  const total = view.getUint32(4, true);
  const out: ModelMesh[] = [];
  let offset = 8;
  for (let m = 0; m < total && offset + 32 <= buffer.byteLength; m++) {
    const nameLength = view.getUint32(offset, true);
    const lon = view.getFloat64(offset + 4, true);
    const lat = view.getFloat64(offset + 12, true);
    const rotation = view.getFloat32(offset + 20, true);
    const count = view.getUint32(offset + 24, true);
    const id = new TextDecoder().decode(new Uint8Array(buffer, offset + 32, nameLength));
    offset += 32 + Math.ceil(nameLength / 4) * 4;
    const positions = new Float32Array(buffer.slice(offset, offset + count * 12));
    offset += count * 12;
    const normals = new Int8Array(buffer.slice(offset, offset + count * 4));
    offset += count * 4;
    const colors = new Uint8Array(buffer.slice(offset, offset + count * 4));
    offset += count * 4;
    out.push({ id, lon, lat, rotation, count, positions, normals, colors });
  }
  return out;
}
