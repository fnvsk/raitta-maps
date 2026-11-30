import { Bus, ChevronRight, Compass, MapPin, Route, Share2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useSheetSnap } from '@/components/Panel';
import { BackButton, Card, Divided, LineChips, Message, SectionTitle, usePhoto } from '@/components/ui';
import { distanceM } from '@/core/geo';
import type { AreaOutline } from '@/core/areas';
import type { LatLon } from '@/core/types';
import { useStops, useWikiSummary } from '@/data/hooks';
import { useUi } from '@/state/ui';

const EARTH_M = 6_371_008;

function ringArea(ring: number[][]) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    sum += ((lon2 - lon1) * Math.PI) / 180 * (2 + Math.sin((lat1 * Math.PI) / 180) + Math.sin((lat2 * Math.PI) / 180));
  }
  return Math.abs((sum * EARTH_M * EARTH_M) / 2);
}

function polygons(area: AreaOutline) {
  return area.geometry.type === 'Polygon' ? [area.geometry.coordinates] : area.geometry.coordinates;
}

export function areaKm2(area: AreaOutline) {
  return polygons(area).reduce((total, [outer, ...holes]) => total + ringArea(outer) - holes.reduce((h, ring) => h + ringArea(ring), 0), 0) / 1e6;
}

function inRing(point: LatLon, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > point.lat !== yj > point.lat && point.lon < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const EDGE_REACH_M = 80;

function metersToRing(point: LatLon, ring: number[][]) {
  const kx = 111_320 * Math.cos((point.lat * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = (ring[j][0] - point.lon) * kx;
    const ay = (ring[j][1] - point.lat) * ky;
    const bx = (ring[i][0] - point.lon) * kx;
    const by = (ring[i][1] - point.lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

export function insideArea(area: AreaOutline, point: LatLon) {
  const [west, south, east, north] = area.bbox;
  const pad = 0.002;
  if (point.lon < west - pad * 2 || point.lon > east + pad * 2 || point.lat < south - pad || point.lat > north + pad) return false;
  return polygons(area).some(([outer, ...holes]) => (inRing(point, outer) && !holes.some((ring) => inRing(point, ring))) || metersToRing(point, outer) <= EDGE_REACH_M);
}

function Fact({ icon, value, label }: { icon: ReactNode; value: string; label: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-[18px] bg-raised px-3.5 py-3">
      <span className="text-(--muted-icon)">{icon}</span>
      <span className="tabular text-[18px] leading-tight font-bold">{value}</span>
      <span className="truncate text-[12.5px] text-muted">{label}</span>
    </div>
  );
}

export function AreaPage() {
  const { t, i18n } = useTranslation();
  useSheetSnap('half');
  const area = useUi((s) => s.areaOutline);
  const { data: stops } = useStops();
  const wiki = useWikiSummary({ wikipedia: area?.wikipedia, wikidata: area?.wikidata }, i18n.language);
  const [shared, setShared] = useState(false);
  const photoState = usePhoto(wiki.data?.image);

  const inside = useMemo(() => (area && stops ? stops.filter((stop) => insideArea(area, stop)) : []), [area, stops]);
  const lineList = useMemo(() => [...new Set(inside.flatMap((stop) => stop.lines))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [inside]);
  const lines = lineList.length;

  if (!area) return (
    <>
      <BackButton />
      <Message>{t('area.gone')}</Message>
    </>
  );

  const [west, south, east, north] = area.bbox;
  const center = { lat: (south + north) / 2, lon: (west + east) / 2 };
  const km2 = areaKm2(area);
  const number = (value: number, digits = 0) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits }).format(value);
  const plan = new URLSearchParams({ view: 'plan', toLat: String(center.lat), toLon: String(center.lon), toName: area.name });
  const photo = photoState === 'ok' ? wiki.data?.image : undefined;
  const share = async () => {
    const url = `https://maps.raitta.fi/area?${new URLSearchParams({ name: area.name, lat: String(center.lat), lon: String(center.lon) })}`;
    try {
      if (navigator.share) await navigator.share({ title: area.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        window.setTimeout(() => setShared(false), 2000);
      }
    } catch {
      return;
    }
  };

  return (
    <>
      {photo ? (
        <div data-sheet-drag className="relative mb-4 touch-none overflow-hidden rounded-[22px] bg-raised">
          <img src={photo} alt={area.name} className="aspect-[16/10] w-full object-cover" />
          <div className="absolute top-2.5 left-2.5">
            <BackButton />
          </div>
        </div>
      ) : null}
      <div data-sheet-drag={photo ? undefined : true} className="mb-4 flex touch-none items-start gap-3 px-1">
        {!photo && <BackButton />}
        <div className="min-w-0 flex-1">
          <h1 className="text-[23px] leading-[1.15] font-bold tracking-[-0.015em] text-balance">{area.name}</h1>
          <p className="mt-1 text-[14px] text-muted">{[t('area.district'), area.city].filter(Boolean).join(' · ')}</p>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 px-1">
        <Link to={`/routes?${plan}&start=1`} className="press primary-fill flex h-12 items-center justify-center gap-2 rounded-full font-semibold">
          <Compass className="size-5" />
          {t('spot.route')}
        </Link>
        <button type="button" onClick={() => void share()} className="press flex h-12 items-center justify-center gap-2 rounded-full bg-raised font-semibold">
          <Share2 className="size-5" />
          {shared ? t('spot.copied') : t('spot.share')}
        </button>
      </div>

      <div className="mb-4 grid grid-cols-3 gap-2 px-1">
        <Fact icon={<MapPin className="size-4.5" />} value={`${number(km2, km2 < 10 ? 1 : 0)} km²`} label={t('area.size')} />
        <Fact icon={<Bus className="size-4.5" />} value={number(inside.length)} label={t('area.stops')} />
        <Fact icon={<Route className="size-4.5" />} value={number(lines)} label={t('area.lines')} />
      </div>

      {wiki.data?.extract && (
        <div className="mb-3 px-1">
          <p className="line-clamp-6 text-[15px] leading-relaxed">{wiki.data.extract}</p>
          {wiki.data.translatedFrom && <p className="mt-1.5 text-[12.5px] text-muted">{t('spot.translated')}</p>}
          {wiki.data.url && (
            <a href={wiki.data.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[14px] font-semibold text-primary">
              {t('spot.readMore')}
            </a>
          )}
        </div>
      )}
      {lineList.length > 0 && (
        <>
          <SectionTitle>{t('area.linesHere')}</SectionTitle>
          <div className="px-1">
            <LineChips lines={lineList} max={24} />
          </div>
        </>
      )}

      {inside.length > 0 && (
        <>
          <SectionTitle>{t('area.stopsHere')}</SectionTitle>
          <Card>
            <Divided>
              {[...inside]
                .sort((a, b) => distanceM(center, a) - distanceM(center, b))
                .slice(0, 8)
                .map((stop) => (
                  <Link key={stop.id} to={`/stops/${stop.id}`} className="press flex items-center gap-3 px-4 py-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                      <Bus className="size-4.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {stop.name} <span className="font-normal text-muted">{stop.code}</span>
                      </span>
                      <span className="mt-1 block">
                        <LineChips lines={stop.lines} max={6} />
                      </span>
                    </span>
                    <ChevronRight className="size-4.5 shrink-0 text-(--muted-icon)" />
                  </Link>
                ))}
            </Divided>
          </Card>
        </>
      )}

      <p className="mt-4 px-1 text-center text-[12px] text-muted">{t('area.source')}</p>
    </>
  );
}
