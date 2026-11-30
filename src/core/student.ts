import { siteUrl } from '@/platform';
import { ROUTE_SERVER } from './driving';
import { distanceM } from './geo';

const BLOB = 'https://f1yoxxxx0uttckpp.public.blob.vercel-storage.com/student-events/live';
const LINKED_CITIES = new Set(['Helsinki', 'Espoo', 'Vantaa', 'Kauniainen']);
const NEAR_CAMPUS_M = 1500;
const LONGEST_EVENT_MS = 3 * 24 * 3600 * 1000;
const AHEAD_MS = 60 * 24 * 3600 * 1000;
const STUDENT_WORDS = /opiskelij|student|yliopisto|ammattikorkeakoulu|korkeakoulu|kampus|campus|\bamk\b|ylioppilas/i;

export interface Institution {
  id: string;
  name: string;
  short: string;
  type: 'university' | 'amk';
  site: string;
}

export interface Campus {
  id: string;
  institution: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
  osm?: string;
}

export interface Campuses {
  institutions: Institution[];
  campuses: Campus[];
}

export interface StudentEvent {
  id: string;
  title: string;
  start: string;
  end?: string;
  city: string;
  place?: string;
  institution?: string;
  description?: string;
  url?: string;
  lat?: number;
  lon?: number;
  image?: string;
  organizer?: string;
  placeDetail?: string;
  allDay?: boolean;
  online?: boolean;
  languages?: string[];
  signUp?: boolean;
  source: 'community' | 'city' | 'university' | 'kide';
}

export interface EventDraft {
  title: string;
  city: string;
  place?: string;
  lat?: number;
  lon?: number;
  languages?: string[];
  institution?: string;
  description?: string;
  url?: string;
  start: string;
  end?: string;
  email?: string;
  language: string;
  company?: string;
}

const REGION_CITIES: Record<string, string[]> = { helsinki: ['Helsinki', 'Espoo', 'Vantaa', 'Kauniainen'] };

export const regionCities = (region: string, name: string) => REGION_CITIES[region] ?? [name];

export const INSTITUTION_COLORS = { university: '#4F46E5', amk: '#0D9488' } as const;

export const cityKey = (city: string) =>
  city
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export async function fetchCommunityEvents(city: string, signal?: AbortSignal): Promise<StudentEvent[]> {
  const res = await fetch(`${BLOB}/${cityKey(city)}.json`, { signal });
  if (res.status === 404 || res.status === 403) return [];
  if (!res.ok) throw new Error(`Student events failed: ${res.status}`);
  const list = (await res.json()) as Omit<StudentEvent, 'source'>[];
  return list.map((event) => ({ ...event, source: 'community' as const }));
}

type Translated = Record<string, string | undefined> | null | undefined;

interface LinkedEvent {
  id: string;
  name?: Translated;
  short_description?: Translated;
  info_url?: Translated;
  start_time?: string | null;
  end_time?: string | null;
  images?: { url?: string }[];
  location?: { name?: Translated; position?: { coordinates?: [number, number] } | null } | null;
}

const pick = (value: Translated, language: string) => (value ? (value[language] ?? value.fi ?? value.en ?? value.sv ?? undefined) : undefined);

export function cityEvents(data: LinkedEvent[], city: string, campuses: Campus[], language: string, now: number): StudentEvent[] {
  return data.flatMap((event): StudentEvent[] => {
    const title = pick(event.name, language);
    const start = event.start_time ? Date.parse(event.start_time) : NaN;
    const end = event.end_time ? Date.parse(event.end_time) : NaN;
    if (!title || !Number.isFinite(start)) return [];
    if (Number.isFinite(end) && (end - start > LONGEST_EVENT_MS || end < now)) return [];
    if (start > now + AHEAD_MS) return [];
    const [lon, lat] = event.location?.position?.coordinates ?? [];
    const near = lat !== undefined && lon !== undefined ? campuses.find((campus) => distanceM(campus, { lat, lon }) <= NEAR_CAMPUS_M) : undefined;
    const description = pick(event.short_description, language);
    if (!near && !STUDENT_WORDS.test(`${title} ${description ?? ''}`)) return [];
    return [
      {
        id: event.id,
        title,
        start: new Date(start).toISOString(),
        end: Number.isFinite(end) ? new Date(end).toISOString() : undefined,
        city,
        place: pick(event.location?.name, language),
        institution: near?.institution,
        description,
        url: pick(event.info_url, language),
        lat,
        lon,
        image: event.images?.[0]?.url,
        source: 'city',
      },
    ];
  });
}

export async function fetchCityEvents(city: string, campuses: Campus[], language: string, signal?: AbortSignal): Promise<StudentEvent[]> {
  if (!LINKED_CITIES.has(city)) return [];
  const res = await fetch(`${ROUTE_SERVER}/events/helsinki`, { signal });
  if (!res.ok) throw new Error(`City events failed: ${res.status}`);
  const json = (await res.json()) as { data?: LinkedEvent[] };
  return cityEvents(json.data ?? [], city, campuses, language, Date.now());
}

export async function fetchRegionEvents(region: string, language: string, signal?: AbortSignal): Promise<StudentEvent[]> {
  const lang = language === 'fi' ? 'fi' : 'en';
  try {
    const ready = await fetch(`${ROUTE_SERVER}/events/${region}.${lang}.json`, { signal });
    if (ready.ok) return (await ready.json()) as StudentEvent[];
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  throw new Error(`Region events missing: ${region}`);
}

export async function sendEvent(draft: EventDraft) {
  const res = await fetch(siteUrl('/api/contribute?kind=event'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  });
  if (!res.ok) throw new Error(`Event failed: ${res.status}`);
}
