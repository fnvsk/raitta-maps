import {
  BedDouble,
  Building2,
  Check,
  Clock,
  Compass,
  Copy,
  Cross,
  Globe,
  GraduationCap,
  Heart,
  Landmark as LandmarkIcon,
  MapPin,
  Phone,
  ShoppingBag,
  ShoppingBasket,
  Trees,
  UtensilsCrossed,
  Briefcase,
  Car,
  Hammer,
  PawPrint,
  Scissors,
  Ticket,
  Share2,
  PencilLine,
  CalendarDays,
  ChevronRight,
  Link2,
  Mail,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useSheetSnap } from '@/components/Panel';
import { PlaceInfoForm } from '@/components/PlaceInfoForm';
import { BackButton, Card, Divided, Message, RowSkeleton, usePhoto } from '@/components/ui';
import { nameOfPoint } from '@/core/geocode';
import { commonsPhoto, inLanguage, sheetPhotoWidth } from '@/core/landmarks';
import { clockOf, openNow, parseOpeningHours, weekRows } from '@/core/openingHours';
import { useCampuses, useCommunityInfo, useLandmarks, usePlaceExtra, usePlaceInfo, usePlaceTags, useRegion, useStudentEvents, useWikiSummary } from '@/data/hooks';
import { INSTITUTION_COLORS, regionCities } from '@/core/student';
import { POI_CATEGORIES, poiGlyphOf, type PoiCategory } from '@/map/style';
import { POI_GLYPH_PATHS, type PoiGlyph } from '@/map/poiGlyphs';
import { placeKey, useSettings } from '@/state/settings';
import { useUi } from '@/state/ui';

const PLACE_ZOOM = 16.2;
const SIGHT_COLOR = '#B45309';
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const CATEGORY_ICONS: Record<PoiCategory, typeof Heart> = {
  education: GraduationCap,
  grocery: ShoppingBasket,
  food: UtensilsCrossed,
  shop: ShoppingBag,
  health: Cross,
  culture: LandmarkIcon,
  lodging: BedDouble,
  nature: Trees,
  service: Building2,
  beauty: Scissors,
  pets: PawPrint,
  car: Car,
  fun: Ticket,
  office: Briefcase,
  craft: Hammer,
};

const categoryOf = (cls: string) => (Object.entries(POI_CATEGORIES).find(([, { classes }]) => cls in classes)?.[0] as PoiCategory | undefined);

function GlyphIcon({ glyph, className }: { glyph: PoiGlyph; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={POI_GLYPH_PATHS[glyph]} />
    </svg>
  );
}

function InfoRow({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
      <span className="shrink-0 text-(--muted-icon)">{icon}</span>
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {action}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={copied ? t('spot.copied') : t('spot.copy')}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}
      className="press grid size-9 shrink-0 place-items-center rounded-full bg-raised text-primary"
    >
      {copied ? <Check className="size-4.5" /> : <Copy className="size-4.5" />}
    </button>
  );
}

function useHoursStatus(text: string | undefined) {
  const { t } = useTranslation();
  const rules = text ? parseOpeningHours(text) : null;
  if (!rules) return null;
  const now = new Date();
  const state = openNow(rules, now);
  const today = (now.getDay() + 6) % 7;
  const allDay = (spans: [number, number][]) => spans.length === 1 && spans[0][0] === 0 && spans[0][1] >= 24 * 60;
  const label = state.open
    ? state.until === undefined || allDay(rules.find((rule) => rule.days.includes(today))?.spans ?? [])
      ? t('spot.openAllDay')
      : t('spot.openUntil', { time: clockOf(state.until) })
    : state.from !== undefined
      ? t('spot.opensAt', { time: clockOf(state.from) })
      : t('spot.closedNow');
  return { open: state.open, label };
}

function Hours({ text }: { text: string }) {
  const { t } = useTranslation();
  const rules = parseOpeningHours(text);
  const now = new Date();
  if (!rules) {
    return (
      <InfoRow icon={<Clock className="size-5" />}>
        <span className="text-[14px] text-muted">{t('spot.hours')}</span>
        <span className="block">{text}</span>
      </InfoRow>
    );
  }
  const state = openNow(rules, now);
  const today = (now.getDay() + 6) % 7;
  const allDay = (spans: [number, number][]) => spans.length === 1 && spans[0][0] === 0 && spans[0][1] >= 24 * 60;
  const dayName = (day: number) => t(`charging.days.${DAY_KEYS[day]}`);
  const status = state.open
    ? state.until === undefined || allDay(rules.find((rule) => rule.days.includes(today))?.spans ?? [])
      ? t('spot.openAllDay')
      : t('spot.openUntil', { time: clockOf(state.until) })
    : state.from !== undefined
      ? t('spot.opensAt', { time: clockOf(state.from) })
      : t('spot.closedNow');
  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3">
        <Clock className="size-5 shrink-0 text-(--muted-icon)" />
        <span className={`font-semibold ${state.open ? 'text-success' : 'text-rose-600 dark:text-rose-400'}`}>{status}</span>
      </div>
      <dl className="mt-2 ml-8 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
        {weekRows(rules).map((row) => {
          const isToday = today >= row.from && today <= row.to;
          const days = row.from === row.to ? dayName(row.from) : `${dayName(row.from)}${row.to - row.from > 1 ? '–' : ', '}${dayName(row.to)}`;
          const hours = !row.spans.length
            ? t('spot.closedDay')
            : allDay(row.spans)
              ? t('spot.openAllDay')
              : row.spans.map(([from, to]) => `${clockOf(from)}–${to === 24 * 60 ? '24:00' : clockOf(to)}`).join(', ');
          return (
            <div key={row.from} className={`contents ${isToday ? 'font-semibold' : 'text-muted'}`}>
              <dt className="first-letter:uppercase">{days}</dt>
              <dd className="tabular-nums">{hours}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function AboutText({ text, wikiUrl, clamp, translated }: { text: string; wikiUrl?: string; clamp: string; translated?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <p className={`${clamp} text-[15px] leading-relaxed`}>{text}</p>
      {translated && <p className="mt-1.5 text-[12.5px] text-muted">{t('spot.translated')}</p>}
      {wikiUrl ? (
        <a href={wikiUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[14px] font-semibold text-primary">
          {t('spot.readMore')}
        </a>
      ) : (
        <p className="mt-2 text-[13px] text-muted">{t('spot.fromSite')}</p>
      )}
    </>
  );
}

function Photo({ src, alt, ready }: { src: string; alt: string; ready: boolean }) {
  return (
    <div data-sheet-drag className="relative mb-4 touch-none overflow-hidden rounded-[22px] bg-raised">
      <img
        src={ready ? src : undefined}
        alt={ready ? alt : ''}
        decoding="async"
        fetchPriority="high"
        className={`aspect-[16/10] w-full object-cover transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}
        style={{ objectPosition: 'center 35%' }}
      />
      <div className="absolute top-2.5 left-2.5">
        <BackButton />
      </div>
    </div>
  );
}

function Action({ label, icon, onClick, href, external, tone = 'plain' }: { label: string; icon: ReactNode; onClick?: () => void; href?: string; external?: boolean; tone?: 'main' | 'plain' | 'on' }) {
  const look = tone === 'main' ? 'primary-fill' : tone === 'on' ? 'bg-rose-500/12 text-rose-500' : 'bg-raised text-ink';
  const body = (
    <>
      <span className={`grid size-12 place-items-center rounded-full ${look}`}>{icon}</span>
      <span className="w-full truncate text-center text-[12px] leading-tight font-medium tracking-[-0.01em] text-muted">{label}</span>
    </>
  );
  const className = 'press flex min-w-0 flex-col items-center gap-1.5';
  if (href && !external) return <Link to={href} className={className}>{body}</Link>;
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{body}</a>;
  return (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
}

export function PlacePage() {
  const { t, i18n } = useTranslation();
  useSheetSnap('half');
  const { source = '', type = '', id = '' } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const setFocus = useUi((s) => s.setFocus);
  const flyTo = useUi((s) => s.flyTo);
  const { data: landmarks } = useLandmarks();
  const landmark = source === 'wd' ? Object.values(landmarks ?? {}).flat().find((item) => item.id === id) : undefined;
  const osm = source === 'osm' ? `${type}(${id})` : null;
  const { data: tags, isLoading, isError } = usePlaceTags(osm);
  const placeId = source === 'osm' && type ? `osm/${type}/${id}` : source === 'wd' ? `wd/${id}` : source === 'ovt' ? `ovt/${id}` : null;
  const { data: community } = useCommunityInfo(placeId);
  const { data: info } = usePlaceInfo(placeId);
  const { data: campusData } = useCampuses(source === 'osm');
  const campus = source === 'osm' ? campusData?.campuses.find((c) => c.osm === `${type}/${id}`) : undefined;
  const institution = campus ? campusData?.institutions.find((inst) => inst.id === campus.institution) : undefined;
  const { id: regionId, config: regionConfig } = useRegion();
  const campusCities = regionCities(regionId, regionConfig.name);
  const { events: regionEvents } = useStudentEvents(institution ? regionId : '', campusCities, []);
  const campusEvents = institution ? regionEvents.filter((event) => event.institution === institution.id).length : 0;
  const own = info?.tags ?? {};
  const [editing, setEditing] = useState(false);

  const lat = landmark?.lat ?? Number(params.get('lat'));
  const lon = landmark?.lon ?? Number(params.get('lon'));
  const name = (landmark ? inLanguage(landmark.name, i18n.language) : (tags?.[`name:${i18n.language}`] ?? tags?.name ?? params.get('name') ?? info?.name ?? '')).split(';')[0].trim();
  const category = categoryOf(params.get('cls') ?? '');

  const glyph = poiGlyphOf(params.get('cls') ?? '', params.get('sub') ?? '');

  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    setFocus({ place: { lat, lon } });
    flyTo({ lat, lon, zoom: PLACE_ZOOM });
    return () => setFocus({});
  }, [lat, lon, setFocus, flyTo]);

  const website = tags?.website ?? tags?.['contact:website'] ?? community?.website ?? own.website ?? own['contact:website'] ?? info?.websites?.find((url) => /^https?:\/\//.test(url));
  const phone = tags?.phone ?? tags?.['contact:phone'] ?? community?.phone ?? own.phone ?? own['contact:phone'] ?? info?.phones?.[0];
  const email = tags?.email ?? tags?.['contact:email'] ?? own.email ?? info?.emails?.[0];
  const socials = [...new Set([tags?.['contact:facebook'], tags?.['contact:instagram'], ...(info?.socials ?? [])].filter((url): url is string => !!url && /^https:\/\//.test(url)))].slice(0, 3);
  const fromOverture = !!info && !tags?.website && !tags?.phone && ((!!info.websites?.length && website === info.websites.find((url) => /^https?:\/\//.test(url))) || (!!info.phones?.length && phone === info.phones[0]) || socials.some((url) => info.socials?.includes(url)));

  const address = tags ? [[tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' '), [tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(' ')].filter(Boolean).join(', ') : source === 'ovt' ? (info?.detail ?? '') : '';
  const wiki = useWikiSummary({ wiki: landmark?.wiki, wikipedia: tags?.wikipedia, wikidata: landmark ? landmark.id : tags?.wikidata }, i18n.language);

  const extra = usePlaceExtra(website);
  const ownHours = extra.data?.hours && parseOpeningHours(extra.data.hours) ? extra.data.hours : undefined;
  const hours = community?.hours ?? ownHours ?? tags?.opening_hours ?? own.opening_hours;

  const photoFile = landmark?.photo ?? (tags?.wikimedia_commons?.startsWith('File:') ? tags.wikimedia_commons.slice(5) : undefined);
  const photo = community?.photos?.[0] ?? (photoFile ? commonsPhoto(photoFile, sheetPhotoWidth(), landmark?.thumb) : tags?.image?.startsWith('https://') ? tags.image : extra.data?.image);
  const photoState = usePhoto(photo);
  const shownPhoto = photoState === 'ok' || photoState === 'loading' ? photo : undefined;
  const about = community?.description ?? wiki.data?.extract ?? (landmark ? undefined : extra.data?.description);
  const plan = new URLSearchParams({ view: 'plan', toLat: String(lat), toLon: String(lon), toName: name || t('plan.mapPoint') });
  const kind = landmark ? t('spot.landmark') : category ? t(`spot.category.${category}`) : '';

  const subtitle = landmark?.about[i18n.language] ?? '';
  const Icon = landmark ? LandmarkIcon : category ? CATEGORY_ICONS[category] : MapPin;
  const tint = landmark ? SIGHT_COLOR : category ? POI_CATEGORIES[category].color : '#475569';

  const path = location.pathname + location.search;
  const favorite = useSettings((s) => s.favoritePlaces.some((place) => placeKey(place.path) === placeKey(path)));
  const toggleFavorite = useSettings((s) => s.toggleFavoritePlace);

  const fromCommunity = !!community && (shownPhoto === community.photos?.[0] || about === community.description || hours === community.hours);
  const credit =
    shownPhoto && shownPhoto === community?.photos?.[0]
      ? null
      : landmark && shownPhoto
        ? t('spot.photoBy', { author: landmark.credit.author, license: landmark.credit.license }).replace(/:\s*,\s*/, ': ').replace(/,\s*,/g, ',')
        : shownPhoto && shownPhoto === extra.data?.image
          ? t('spot.photoSite')
          : null;

  const status = useHoursStatus(hours);
  const iconTile = (
    <span className="grid size-10 shrink-0 place-items-center rounded-[13px]" style={{ background: `${tint}1f`, color: tint }}>
      {glyph && !landmark ? <GlyphIcon glyph={glyph} className="size-5" /> : <Icon className="size-5" />}
    </span>
  );
  const save = () => toggleFavorite({ path, name: name || t('plan.mapPoint'), lat, lon, kind: kind || undefined });
  const [shared, setShared] = useState(false);
  const share = async () => {
    const url = `https://maps.raitta.fi${location.pathname.replace(/^\/app/, '')}${location.search}`;
    try {
      if (navigator.share) await navigator.share({ title: name || t('plan.mapPoint'), url });
      else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        window.setTimeout(() => setShared(false), 2000);
      }
    } catch {
      return;
    }
  };
  const nearAddress = useQuery({
    queryKey: ['address-of', lat, lon],
    queryFn: ({ signal }) => nameOfPoint({ lat, lon }, signal),
    enabled: !address && !isLoading && source !== 'ovt' && Number.isFinite(lat) && Number.isFinite(lon),
    staleTime: Infinity,
    retry: false,
  });
  const shownAddress = address || nearAddress.data || '';
  const actions = [
    <Action key="route" label={t('spot.route')} tone="main" href={`/routes?${plan}&start=1`} icon={<Compass className="size-5" />} />,
    phone ? <Action key="call" label={t('spot.phone')} href={`tel:${phone.replaceAll(' ', '')}`} external icon={<Phone className="size-5" />} /> : null,
    website ? <Action key="site" label={t('spot.website')} href={website} external icon={<Globe className="size-5" />} /> : null,
    Number.isFinite(lat) ? (
      <Action key="save" label={favorite ? t('spot.saved') : t('spot.save')} tone={favorite ? 'on' : 'plain'} onClick={save} icon={<Heart className="size-5" fill={favorite ? 'currentColor' : 'none'} />} />
    ) : null,
    <Action key="share" label={shared ? t('spot.copied') : t('spot.share')} onClick={() => void share()} icon={<Share2 className="size-5" />} />,
  ].filter(Boolean);

  if (editing && placeId) {
    return <PlaceInfoForm place={placeId} name={name || t('plan.mapPoint')} lat={Number.isFinite(lat) ? lat : undefined} lon={Number.isFinite(lon) ? lon : undefined} onClose={() => setEditing(false)} />;
  }

  return (
    <>
      {shownPhoto && <Photo src={shownPhoto} alt={name} ready={photoState === 'ok'} />}

      <div data-sheet-drag={shownPhoto ? undefined : true} className="mb-4 flex touch-none items-start gap-3 px-1">
        {!shownPhoto && <BackButton />}
        {!shownPhoto && iconTile}
        <div className="min-w-0 flex-1">
          <h1 className="text-[23px] leading-[1.15] font-bold tracking-[-0.015em] text-balance">{name || t('plan.mapPoint')}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
            {kind && (
              <span className="inline-flex items-center gap-1.5">
                {shownPhoto && (
                  <span className="grid size-5 place-items-center rounded-[6px]" style={{ background: `${tint}24`, color: tint }}>
                    {glyph && !landmark ? <GlyphIcon glyph={glyph} className="size-3.5" /> : <Icon className="size-3.5" />}
                  </span>
                )}
                {kind}
              </span>
            )}
            {kind && status && <span aria-hidden>·</span>}
            {status && <span className={`font-semibold ${status.open ? 'text-success' : 'text-rose-600 dark:text-rose-400'}`}>{status.label}</span>}
          </div>
          {subtitle && <p className="mt-1 text-[14px] text-muted first-letter:uppercase">{subtitle}</p>}
        </div>
      </div>

      <div className="mb-4 grid gap-1 px-1" style={{ gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))` }}>
        {actions}
      </div>

      {institution && (
        <Link
          to={`/student?${new URLSearchParams({ institution: institution.id })}`}
          className="press mb-4 flex items-center gap-3 rounded-[20px] px-4 py-3.5 text-white"
          style={{ background: `linear-gradient(135deg, ${INSTITUTION_COLORS[institution.type]}, ${INSTITUTION_COLORS[institution.type]}cc)` }}
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/20">
            <CalendarDays className="size-5.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16.5px] font-bold">{t('student.eventsOf', { name: institution.short })}</span>
            <span className="block truncate text-[13px] text-white/85">{campusEvents ? t('student.upcoming', { count: campusEvents }) : t('student.eventsHint')}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-white/85" />
        </Link>
      )}

      {about && (
        <div className="mb-4 px-1">
          <AboutText text={about} wikiUrl={wiki.data?.url} clamp="line-clamp-5" translated={about === wiki.data?.extract && !!wiki.data?.translatedFrom} />
        </div>
      )}

      {osm && isLoading && <RowSkeleton rows={2} />}
      {osm && isError && <Message>{t('spot.failed')}</Message>}
      {hours && (
        <Card className="mb-3">
          <Hours text={hours} />
        </Card>
      )}
      {(shownAddress || phone || website || email || socials.length > 0) && (
        <Card>
          <Divided>
            {shownAddress && (
              <InfoRow icon={<MapPin className="size-5" />} action={<CopyButton text={shownAddress} />}>
                <span className="block text-[13px] text-muted">{t('spot.address')}</span>
                {shownAddress}
              </InfoRow>
            )}
            {phone && (
              <InfoRow icon={<Phone className="size-5" />} action={<CopyButton text={phone} />}>
                <a href={`tel:${phone.replaceAll(' ', '')}`} className="font-medium text-primary">
                  {phone}
                </a>
              </InfoRow>
            )}
            {website && (
              <InfoRow icon={<Globe className="size-5" />}>
                <a href={website} target="_blank" rel="noopener noreferrer" className="font-medium break-all text-primary">
                  {website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                </a>
              </InfoRow>
            )}
            {email && (
              <InfoRow icon={<Mail className="size-5" />} action={<CopyButton text={email} />}>
                <a href={`mailto:${email}`} className="font-medium break-all text-primary">
                  {email}
                </a>
              </InfoRow>
            )}
            {socials.map((url) => (
              <InfoRow key={url} icon={<Link2 className="size-5" />}>
                <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium break-all text-primary">
                  {/facebook\.com/.test(url) ? 'Facebook' : /instagram\.com/.test(url) ? 'Instagram' : /tiktok\.com/.test(url) ? 'TikTok' : url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                </a>
              </InfoRow>
            ))}
          </Divided>
        </Card>
      )}
      {placeId && (
        <button type="button" onClick={() => setEditing(true)} className="press mt-3 flex w-full items-center gap-3 rounded-[20px] bg-raised px-4 py-3.5 text-left">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
            <PencilLine className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t('contribute.add')}</span>
            <span className="block text-[13px] text-muted">{t('contribute.hint')}</span>
          </span>
        </button>
      )}
      <p className="mt-3 px-1 text-center text-[12px] text-muted">{[credit, fromCommunity ? t('contribute.community') : null, osm ? t('spot.source') : null, fromOverture || source === 'ovt' ? 'Overture Maps' : null].filter(Boolean).join(' · ')}</p>
    </>
  );
}
