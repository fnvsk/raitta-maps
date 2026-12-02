import type { Feature, FeatureCollection, Polygon } from 'geojson';

type Ring = [number, number][];

interface Part {
  ring: Ring;
  base: number;
  top: number;
  color: string;
}

interface Landmark {
  name: string;
  lat: number;
  lon: number;
  rotation?: number;
  parts: () => Part[];
}

const METRE_LAT = 1 / 111_320;
const CONCRETE = '#E4E6E9';
const GLASS = '#3A4A5C';
const COPPER = '#6FA593';
const PLASTER = '#F3EFE6';
const RED = '#D9544A';

const square = (width: number, depth: number, x = 0, y = 0): Ring => [
  [x - width / 2, y - depth / 2],
  [x + width / 2, y - depth / 2],
  [x + width / 2, y + depth / 2],
  [x - width / 2, y + depth / 2],
  [x - width / 2, y - depth / 2],
];

const circle = (radius: number, x = 0, y = 0, sides = 24): Ring => {
  const ring: Ring = [];
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    ring.push([x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]);
  }
  return ring;
};

const box = (width: number, depth: number, height: number, x: number, y: number, z: number, color: string): Part[] => [
  { ring: square(width, depth, x, y), base: z, top: z + height, color },
];

const column = (bottom: number, top: number, height: number, z: number, color: string, x = 0, y = 0, sides = 24): Part[] => {
  const steps = Math.abs(bottom - top) < 0.3 ? 1 : Math.max(2, Math.min(10, Math.ceil(height / 5)));
  return Array.from({ length: steps }, (_, i) => {
    const radius = bottom + ((top - bottom) * (i + 0.5)) / steps;
    return { ring: circle(radius, x, y, sides), base: z + (height * i) / steps, top: z + (height * (i + 1)) / steps, color };
  });
};

const dome = (radius: number, z: number, color: string, x = 0, y = 0, steps = 7): Part[] =>
  Array.from({ length: steps }, (_, i) => {
    const from = (i / steps) * (Math.PI / 2);
    const to = ((i + 1) / steps) * (Math.PI / 2);
    return { ring: circle(radius * Math.cos(from), x, y), base: z + radius * Math.sin(from), top: z + radius * Math.sin(to), color };
  });

const gable = (length: number, width: number, height: number, x: number, y: number, z: number, color: string, steps = 5): Part[] =>
  Array.from({ length: steps }, (_, i) => ({
    ring: square(length, width * (1 - i / steps), x, y),
    base: z + (height * i) / steps,
    top: z + (height * (i + 1)) / steps,
    color,
  }));


export const LANDMARK_MODELS: Landmark[] = [
  {
    name: 'Näsinneula',
    lat: 61.50497,
    lon: 23.74329,
    parts: () => [
      ...column(16, 13, 4, 0, '#C9CED4'),
      ...column(10, 6.5, 112, 4, CONCRETE),
      ...column(6.5, 18, 8, 116, CONCRETE),
      ...column(18, 18, 3.4, 124, GLASS),
      ...column(18, 17, 3, 127.4, CONCRETE),
      ...column(17, 17, 3, 130.4, GLASS),
      ...column(17, 10, 5, 133.4, CONCRETE),
      ...column(2.2, 0.6, 30, 138, RED, 0, 0, 10),
    ],
  },
  {
    name: 'Helsinki Central Station tower',
    lat: 60.1713,
    lon: 24.9436,
    parts: () => [...box(13, 13, 42, 0, 0, 0, '#B8BBA8'), ...box(14, 14, 1, 0, 0, 34, '#F4EFD8'), ...box(10, 10, 5, 0, 0, 42, '#A9AC98'), ...column(4.5, 0.6, 7, 47, COPPER, 0, 0, 8)],
  },
  {
    name: 'Turku Castle',
    lat: 60.43534,
    lon: 22.22862,
    rotation: -38,
    parts: () => [
      ...box(118, 36, 22, 0, 0, 0, PLASTER),
      ...gable(118, 36, 13, 0, 0, 22, '#5B3C33'),
      ...box(44, 18, 34, -6, 0, 0, PLASTER),
      ...gable(44, 18, 10, -6, 0, 34, '#5B3C33'),
      ...[12, -12].flatMap((y) => [...column(9, 9, 30, 0, PLASTER, 60, y), ...column(10, 0.5, 12, 30, '#5B3C33', 60, y)]),
    ],
  },
  {
    name: 'Puijo Tower',
    lat: 62.90943,
    lon: 27.6553,
    parts: () => [
      ...column(7, 5.5, 62, 0, CONCRETE),
      ...column(11, 13, 3, 62, CONCRETE),
      ...column(13, 13, 4, 65, GLASS),
      ...column(13, 9, 3, 69, CONCRETE),
      ...column(1.2, 0.4, 8, 72, RED, 0, 0, 8),
    ],
  },
  {
    name: 'Temppeliaukio Church',
    lat: 60.172985,
    lon: 24.925238,
    parts: () => [...column(22, 20, 6, 0, '#9A958C', 0, 0, 28), ...dome(15, 6, '#B87333', 0, 0, 5), ...column(16, 16, 0.6, 6, '#D8E3EA', 0, 0, 28)],
  },
];

export const LANDMARK_POINTS: [number, number][] = LANDMARK_MODELS.filter((landmark) => landmark.name !== 'Helsinki Central Station tower').map((landmark) => [landmark.lon, landmark.lat]);

export function landmarkModelsGeoJson(): FeatureCollection<Polygon> {
  const features: Feature<Polygon>[] = [];
  for (const landmark of LANDMARK_MODELS) {
    const angle = ((landmark.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const metreLon = METRE_LAT / Math.cos((landmark.lat * Math.PI) / 180);
    const place = ([x, y]: [number, number]): [number, number] => {
      const east = x * cos - y * sin;
      const north = x * sin + y * cos;
      return [Number((landmark.lon + east * metreLon).toFixed(7)), Number((landmark.lat + north * METRE_LAT).toFixed(7))];
    };
    for (const part of landmark.parts()) {
      features.push({
        type: 'Feature',
        properties: { base: Number(part.base.toFixed(2)), top: Number(part.top.toFixed(2)), color: part.color },
        geometry: { type: 'Polygon', coordinates: [part.ring.map(place)] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
