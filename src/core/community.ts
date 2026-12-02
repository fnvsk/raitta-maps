import { siteUrl } from '@/platform';

const BLOB = 'https://f1yoxxxx0uttckpp.public.blob.vercel-storage.com/place-info/live';

export const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
export type Day = (typeof DAYS)[number];

export interface DayHours {
  open: boolean;
  from: string;
  to: string;
}

export interface CommunityInfo {
  hours?: string;
  description?: string;
  phone?: string;
  website?: string;
  photos?: string[];
  updated?: number;
}

export interface Contribution {
  place: string;
  name: string;
  lat?: number;
  lon?: number;
  hours?: string;
  description?: string;
  phone?: string;
  website?: string;
  email?: string;
  owner?: boolean;
  photos: string[];
  language: string;
  company?: string;
}

export function webLink(value: string) {
  const text = value.trim().replace(/\s+/g, '');
  if (!text) return '';
  if (/^[a-z][a-z\d+.-]*:/i.test(text)) return text;
  return `https://${text.replace(/^\/+/, '')}`;
}

export const contributionKey = (place: string) => place.replaceAll('/', '-');

export async function fetchCommunityInfo(place: string, signal?: AbortSignal): Promise<CommunityInfo | null> {
  const res = await fetch(`${BLOB}/${contributionKey(place)}.json`, { signal });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`Community info failed: ${res.status}`);
  return (await res.json()) as CommunityInfo;
}

export function openingHoursOf(days: Record<Day, DayHours>) {
  const value = (day: Day) => (days[day].open ? `${days[day].from}-${days[day].to}` : 'off');
  const rules: string[] = [];
  let start = 0;
  for (let i = 1; i <= DAYS.length; i++) {
    if (i < DAYS.length && value(DAYS[i]) === value(DAYS[start])) continue;
    const range = i - 1 === start ? DAYS[start] : `${DAYS[start]}-${DAYS[i - 1]}`;
    rules.push(`${range} ${value(DAYS[start])}`);
    start = i;
  }
  return rules.join('; ');
}

export async function sendContribution(contribution: Contribution) {
  const res = await fetch(siteUrl('/api/contribute?kind=place'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(contribution),
  });
  if (!res.ok) throw new Error(`Contribution failed: ${res.status}`);
}

const PHOTO_EDGE = 1600;
const PHOTO_QUALITY = 0.82;

export async function shrinkPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', PHOTO_QUALITY);
}
