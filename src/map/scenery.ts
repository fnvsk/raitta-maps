import { MercatorCoordinate, type CustomLayerInterface, type Map as MapLibre } from 'maplibre-gl';
import { parseModels, type ModelMesh } from './modelFile';
import type { TreeInstances } from './trees';

export const SCENERY_LAYER = 'raita-scenery';

const LANDMARK_ZOOM = 12.5;
const LANDMARK_FULL_ZOOM = 14;
const LANDMARK_RANGE_M = 30_000;
const TREE_ZOOM = 15;
const TREE_FULL_ZOOM = 16.4;
const INSTANCE_FLOATS = 5;
const CELL_ZOOM = 13;
const CELL_FULL_ZOOM = 14;
const CELL_CACHE = 8;
const BLOCK_REACH_M = 1600;
const CELL_MARGIN_DEG = 0.12;

let modelsPromise: Promise<ModelMesh[]> | null = null;

interface CellIndex {
  cellLat: number;
  cellLon: number;
  cells: Set<string>;
}

let indexPromise: Promise<CellIndex | null> | null = null;

function loadIndex(url: string) {
  indexPromise ??= fetch(url)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
    .then((data: { cellLat: number; cellLon: number; cells: string[] }) => ({ cellLat: data.cellLat, cellLon: data.cellLon, cells: new Set(data.cells) }))
    .catch(() => {
      indexPromise = null;
      return null;
    });
  return indexPromise;
}

async function fetchCell(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const buffer = await response.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return parseModels(buffer);
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return parseModels(await new Response(stream).arrayBuffer());
}

export function loadModels(url: string) {
  modelsPromise ??= fetch(url)
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
    .then(parseModels)
    .catch(() => {
      modelsPromise = null;
      return [];
    });
  return modelsPromise;
}

const VERTEX = `#version 300 es
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec4 a_normal;
layout(location = 2) in vec4 a_color;
layout(location = 3) in vec4 i_place;
layout(location = 4) in float i_tint;
uniform mat4 u_mvp;
uniform vec2 u_turn;
uniform float u_grow;
uniform float u_instanced;
out vec3 v_color;
out vec3 v_normal;
out float v_glass;
out float v_height;
out float v_themed;
void main() {
  float c = u_turn.x;
  float s = u_turn.y;
  vec3 p = a_pos;
  vec3 offset = vec3(0.0);
  float tint = 1.0;
  if (u_instanced > 0.5) {
    c = cos(i_place.w);
    s = sin(i_place.w);
    p *= i_place.z;
    offset = vec3(i_place.x, i_place.y, 0.0);
    tint = i_tint;
  }
  vec3 n = a_normal.xyz;
  vec3 r = vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z * u_grow) + offset;
  v_normal = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z);
  v_color = a_color.rgb * tint;
  v_themed = a_color.a >= 0.75 && a_color.a < 0.9 ? 1.0 : 0.0;
  v_glass = a_color.a < 0.15 ? 1.0 : 0.0;
  v_height = r.z;
  gl_Position = u_mvp * vec4(r, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 v_color;
in vec3 v_normal;
in float v_glass;
in float v_height;
in float v_themed;
uniform vec3 u_sun;
uniform float u_dark;
out vec4 fragColor;
void main() {
  vec3 n = normalize(v_normal);
  float diffuse = max(dot(n, u_sun), 0.0);
  float sky = 0.5 + 0.5 * n.z;
  vec3 color = v_color;
  if (v_themed > 0.5) {
    vec3 roof = u_dark > 0.5 ? vec3(0.216, 0.227, 0.255) : vec3(0.788, 0.769, 0.729);
    vec3 wall = u_dark > 0.5 ? vec3(0.180, 0.192, 0.216) : vec3(0.839, 0.820, 0.784);
    color = (n.z > 0.6 ? roof : wall) * v_color;
  }
  vec3 lit = v_themed > 0.5 ? color * (mix(0.66, 0.84, sky) + diffuse * 0.26) : color * (mix(0.44, 0.74, sky) + diffuse * 0.56);
  if (u_dark > 0.5 && v_themed < 0.5) lit *= 0.6;
  if (v_glass > 0.5) {
    lit = u_dark > 0.5 ? vec3(0.94, 0.86, 0.68) * (0.62 + 0.2 * sky) : mix(v_color, vec3(0.6, 0.74, 0.86), 0.45) * (0.62 + diffuse * 0.35);
  }
  float spec = pow(max(dot(n, normalize(u_sun + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);
  lit += spec * (v_glass > 0.5 ? 0.3 : 0.08) * (u_dark > 0.5 ? 0.35 : 1.0);
  lit *= mix(0.74, 1.0, clamp(v_height / 3.0, 0.0, 1.0));
  fragColor = vec4(lit, 1.0);
}`;

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  count: number;
  lon: number;
  lat: number;
  place: number[];
  turn: [number, number];
  tree: 'leaf' | 'fir' | null;
}

export interface SceneryView {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function multiply(a: ArrayLike<number>, b: ArrayLike<number>) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function placement(lon: number, lat: number) {
  const point = MercatorCoordinate.fromLngLat([lon, lat]);
  const metre = point.meterInMercatorCoordinateUnits();
  return [metre, 0, 0, 0, 0, -metre, 0, 0, 0, 0, metre, 0, point.x, point.y, 0, 1];
}

export interface SceneryLayer extends CustomLayerInterface {
  setTrees(trees: TreeInstances | null): void;
  setView(view: SceneryView): void;
  ready(): boolean;
}

interface SceneryOptions {
  url: string;
  cellsUrl: string;
  dark: () => boolean;
  trees: TreeInstances | null;
  onReady?: () => void;
}

export function createSceneryLayer({ url, cellsUrl, dark, trees: initialTrees, onReady }: SceneryOptions): SceneryLayer {
  let map: MapLibre | null = null;
  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let meshes: GpuMesh[] = [];
  let trees = initialTrees;
  let treesDirty = true;
  let leafBuffer: WebGLBuffer | null = null;
  let firBuffer: WebGLBuffer | null = null;
  let leafCount = 0;
  let firCount = 0;
  let loaded = false;
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  const cells = new Map<string, GpuMesh[]>();
  const pending = new Set<string>();
  let wanted = new Set<string>();

  const compile = (context: WebGL2RenderingContext, type: number, source: string) => {
    const shader = context.createShader(type)!;
    context.shaderSource(shader, source);
    context.compileShader(shader);
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
      context.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const build = (context: WebGL2RenderingContext, source: ModelMesh[]) =>
    source.map((mesh) => {
      const vao = context.createVertexArray()!;
      context.bindVertexArray(vao);
      const attribute = (data: ArrayBufferView, location: number, size: number, type: number, normalized: boolean) => {
        const buffer = context.createBuffer()!;
        context.bindBuffer(context.ARRAY_BUFFER, buffer);
        context.bufferData(context.ARRAY_BUFFER, data, context.STATIC_DRAW);
        context.enableVertexAttribArray(location);
        context.vertexAttribPointer(location, size, type, normalized, 0, 0);
        return buffer;
      };
      const buffers = [
        attribute(mesh.positions, 0, 3, context.FLOAT, false),
        attribute(mesh.normals, 1, 4, context.BYTE, true),
        attribute(mesh.colors, 2, 4, context.UNSIGNED_BYTE, true),
      ];
      const turn = (mesh.rotation * Math.PI) / 180;
      context.bindVertexArray(null);
      context.bindBuffer(context.ARRAY_BUFFER, null);
      const gpu: GpuMesh = {
        vao,
        buffers,
        count: mesh.count,
        lon: mesh.lon,
        lat: mesh.lat,
        place: placement(mesh.lon, mesh.lat),
        turn: [Math.cos(turn), Math.sin(turn)],
        tree: mesh.id === 'tree-leaf' ? 'leaf' : mesh.id === 'tree-fir' ? 'fir' : null,
      };
      return gpu;
    });

  const release = (context: WebGL2RenderingContext, list: GpuMesh[]) => {
    for (const mesh of list) {
      context.deleteVertexArray(mesh.vao);
      for (const buffer of mesh.buffers) context.deleteBuffer(buffer);
    }
  };

  const upload = (context: WebGL2RenderingContext, source: ModelMesh[]) => {
    meshes = build(context, source);
    loaded = true;
    onReady?.();
    map?.triggerRepaint();
  };

  const syncTrees = (context: WebGL2RenderingContext) => {
    treesDirty = false;
    const fill = (buffer: WebGLBuffer | null, data: Float32Array | undefined) => {
      if (!data?.length) return { buffer, count: 0 };
      const target = buffer ?? context.createBuffer()!;
      context.bindBuffer(context.ARRAY_BUFFER, target);
      context.bufferData(context.ARRAY_BUFFER, data, context.DYNAMIC_DRAW);
      return { buffer: target, count: data.length / INSTANCE_FLOATS };
    };
    const leaf = fill(leafBuffer, trees?.leaf);
    const fir = fill(firBuffer, trees?.fir);
    leafBuffer = leaf.buffer;
    leafCount = leaf.count;
    firBuffer = fir.buffer;
    firCount = fir.count;
    context.bindBuffer(context.ARRAY_BUFFER, null);
  };

  return {
    id: SCENERY_LAYER,
    type: 'custom',
    renderingMode: '3d',
    ready: () => loaded,
    setView(view) {
      if (view.zoom < CELL_ZOOM - 0.5) return;
      void loadIndex(`${cellsUrl}index.json`).then((index) => {
        const context = gl;
        if (!index || !context) return;
        const next = new Set<string>();
        for (let lat = Math.floor((view.south - CELL_MARGIN_DEG) / index.cellLat) * index.cellLat; lat <= view.north + CELL_MARGIN_DEG; lat += index.cellLat) {
          for (let lon = Math.floor((view.west - CELL_MARGIN_DEG * 2) / index.cellLon) * index.cellLon; lon <= view.east + CELL_MARGIN_DEG * 2; lon += index.cellLon) {
            const key = `${lat.toFixed(1)}_${Math.round(lon)}`;
            if (index.cells.has(key)) next.add(key);
          }
        }
        wanted = next;
        for (const key of next) {
          const ready = cells.get(key);
          if (ready) {
            cells.delete(key);
            cells.set(key, ready);
            continue;
          }
          if (pending.has(key)) continue;
          pending.add(key);
          fetchCell(`${cellsUrl}${key}.bin.gz`)
            .then((source) => {
              if (gl !== context) return;
              cells.set(key, build(context, source));
              for (const old of [...cells.keys()]) {
                if (cells.size <= CELL_CACHE) break;
                if (wanted.has(old)) continue;
                release(context, cells.get(old) ?? []);
                cells.delete(old);
              }
              map?.triggerRepaint();
            })
            .catch(() => undefined)
            .finally(() => pending.delete(key));
        }
      });
    },
    setTrees(next) {
      trees = next;
      treesDirty = true;
      map?.triggerRepaint();
    },
    onAdd(target, context) {
      map = target;
      if (typeof WebGL2RenderingContext === 'undefined' || !(context instanceof WebGL2RenderingContext)) return;
      gl = context;
      const vertex = compile(context, context.VERTEX_SHADER, VERTEX);
      const fragment = compile(context, context.FRAGMENT_SHADER, FRAGMENT);
      if (!vertex || !fragment) return;
      const linked = context.createProgram()!;
      context.attachShader(linked, vertex);
      context.attachShader(linked, fragment);
      context.linkProgram(linked);
      context.deleteShader(vertex);
      context.deleteShader(fragment);
      if (!context.getProgramParameter(linked, context.LINK_STATUS)) return;
      program = linked;
      for (const name of ['u_mvp', 'u_turn', 'u_grow', 'u_instanced', 'u_sun', 'u_dark']) uniforms[name] = context.getUniformLocation(linked, name);
      void loadModels(url).then((source) => {
        if (gl === context && program && source.length) upload(context, source);
      });
    },
    onRemove() {
      const context = gl;
      gl = null;
      map = null;
      if (!context) return;
      release(context, meshes);
      meshes = [];
      for (const list of cells.values()) release(context, list);
      cells.clear();
      if (leafBuffer) context.deleteBuffer(leafBuffer);
      if (firBuffer) context.deleteBuffer(firBuffer);
      leafBuffer = firBuffer = null;
      if (program) context.deleteProgram(program);
      program = null;
    },
    render(_context, options) {
      const context = gl;
      if (!context || !program || !loaded || !map) return;
      const zoom = map.getZoom();
      if (zoom < LANDMARK_ZOOM) return;
      if (treesDirty) syncTrees(context);
      const projection = options.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>;
      const center = map.getCenter();

      context.useProgram(program);
      context.enable(context.DEPTH_TEST);
      context.depthFunc(context.LEQUAL);
      context.depthMask(true);
      context.disable(context.BLEND);
      context.disable(context.CULL_FACE);
      context.disable(context.STENCIL_TEST);
      context.uniform3f(uniforms.u_sun, -0.42, -0.52, 0.74);
      context.uniform1f(uniforms.u_dark, dark() ? 1 : 0);

      context.uniform1f(uniforms.u_grow, 0.6 + 0.4 * clamp01((zoom - LANDMARK_ZOOM) / (LANDMARK_FULL_ZOOM - LANDMARK_ZOOM)));
      context.uniform1f(uniforms.u_instanced, 0);
      context.vertexAttrib4f(3, 0, 0, 1, 0);
      context.vertexAttrib1f(4, 1);
      const lonMetre = 111_320 * Math.cos((center.lat * Math.PI) / 180);
      for (const mesh of meshes) {
        if (mesh.tree) continue;
        const dx = (mesh.lon - center.lng) * lonMetre;
        const dy = (mesh.lat - center.lat) * 111_320;
        if (dx * dx + dy * dy > LANDMARK_RANGE_M * LANDMARK_RANGE_M) continue;
        context.uniformMatrix4fv(uniforms.u_mvp, false, multiply(projection, mesh.place));
        context.uniform2f(uniforms.u_turn, mesh.turn[0], mesh.turn[1]);
        context.bindVertexArray(mesh.vao);
        context.drawArrays(context.TRIANGLES, 0, mesh.count);
      }

      if (zoom >= CELL_ZOOM - 0.2 && cells.size) {
        context.uniform1f(uniforms.u_grow, 0.6 + 0.4 * clamp01((zoom - CELL_ZOOM) / (CELL_FULL_ZOOM - CELL_ZOOM)));
        context.uniform2f(uniforms.u_turn, 1, 0);
        const reach = Math.min(LANDMARK_RANGE_M, 4000 * 2 ** (16 - zoom)) + BLOCK_REACH_M;
        for (const list of cells.values()) {
          for (const mesh of list) {
            const dx = (mesh.lon - center.lng) * lonMetre;
            const dy = (mesh.lat - center.lat) * 111_320;
            if (dx * dx + dy * dy > reach * reach) continue;
            context.uniformMatrix4fv(uniforms.u_mvp, false, multiply(projection, mesh.place));
            context.bindVertexArray(mesh.vao);
            context.drawArrays(context.TRIANGLES, 0, mesh.count);
          }
        }
      }

      if (trees && zoom >= TREE_ZOOM - 0.3 && (leafCount || firCount)) {
        context.uniform1f(uniforms.u_grow, 0.25 + 0.75 * clamp01((zoom - TREE_ZOOM) / (TREE_FULL_ZOOM - TREE_ZOOM)));
        context.uniform1f(uniforms.u_instanced, 1);
        context.uniform2f(uniforms.u_turn, 1, 0);
        context.uniformMatrix4fv(uniforms.u_mvp, false, multiply(projection, placement(trees.lon, trees.lat)));
        for (const mesh of meshes) {
          if (!mesh.tree) continue;
          const buffer = mesh.tree === 'fir' ? firBuffer : leafBuffer;
          const instances = mesh.tree === 'fir' ? firCount : leafCount;
          if (!buffer || !instances) continue;
          context.bindVertexArray(mesh.vao);
          context.bindBuffer(context.ARRAY_BUFFER, buffer);
          context.enableVertexAttribArray(3);
          context.vertexAttribPointer(3, 4, context.FLOAT, false, INSTANCE_FLOATS * 4, 0);
          context.vertexAttribDivisor(3, 1);
          context.enableVertexAttribArray(4);
          context.vertexAttribPointer(4, 1, context.FLOAT, false, INSTANCE_FLOATS * 4, 16);
          context.vertexAttribDivisor(4, 1);
          context.drawArraysInstanced(context.TRIANGLES, 0, mesh.count, instances);
        }
      }

      context.bindVertexArray(null);
      context.bindBuffer(context.ARRAY_BUFFER, null);
      context.useProgram(null);
    },
  };
}
