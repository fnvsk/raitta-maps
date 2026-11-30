import { BellPlus, Briefcase, ClipboardCheck, Languages, CalendarPlus, ChevronDown, Dumbbell, ExternalLink, GraduationCap, MapPin, Music, Navigation, PartyPopper, Presentation, Search, Star, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RichText } from '@/components/RichText';
import { downloadIcs, googleCalendarUrl } from '@/core/calendar';
import { INSTITUTION_COLORS, type Institution, type StudentEvent } from '@/core/student';
import { useSettings } from '@/state/settings';

const FIRST_DAYS = 3;
const SPOKEN = ['fi', 'en', 'sv', 'ru', 'et'];

const languageName = (code: string, language: string) => {
  try {
    return new Intl.DisplayNames([language], { type: 'language' }).of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
};
const SOON_MS = 2 * 3600 * 1000;
const ARRIVE_EARLY_MS = 5 * 60 * 1000;

const KINDS = {
  party: { icon: PartyPopper, words: /joulu|sitsi|sitz|bilee|pikkujoulu|party|appro|gaala|gala|juhla|vappu|wappu|klubi|club|disco|karaoke|risteily|cruise|baari|bar\b|ball/i },
  sport: { icon: Dumbbell, words: /sport|urheilu|liikunta|kuntosali|uinti|futis|jalkapallo|salibandy|sähly|vakiovuoro|turnaus|tournament|pelivuoro|juoksu|run\b|yoga|jooga|kiipeily|tanssi|dance/i },
  talk: { icon: Presentation, words: /luento|seminaari|webinaari|lecture|seminar|talk|väitös|konferenssi|conference|congress|workshop|työpaja|kurssi|course|koulutus|tiede|science|tutkimus/i },
  culture: { icon: Music, words: /konsertti|concert|teatteri|theatre|theater|leffa|movie|elokuva|näyttely|exhibition|musiikki|music|keikka|gig|kuoro|choir|taide|art\b|ompelu|kirja/i },
  career: { icon: Briefcase, words: /\bura|career|rekry|recruit|messu|fair\b|työelämä|työnhaku|job|excursion|ekskursio|vierailu|visit/i },
} as const;
type Kind = keyof typeof KINDS;
const KIND_ORDER = Object.keys(KINDS) as Kind[];

const WHEN = ['all', 'today', 'week', 'weekend', 'saved'] as const;
type When = (typeof WHEN)[number];

export const kindOf = (event: StudentEvent): Kind | null => {
  const text = `${event.title} ${event.organizer ?? ''}`;
  return KIND_ORDER.find((kind) => KINDS[kind].words.test(text)) ?? null;
};

const dayStart = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();

function inWindow(event: StudentEvent, when: When, saved: string[]) {
  if (when === 'all') return true;
  if (when === 'saved') return saved.includes(event.id);
  const start = new Date(event.start).getTime();
  const end = new Date(event.end ?? event.start).getTime();
  const now = Date.now();
  const today = dayStart(new Date());
  const day = 86400_000;
  if (when === 'today') return start < today + day && end >= now;
  if (when === 'week') return start < today + 7 * day;
  const weekday = new Date().getDay();
  const saturday = weekday === 0 ? today - day : today + ((6 - weekday + 7) % 7) * day;
  return start < saturday + 2 * day && end >= Math.max(saturday, now);
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold ${active ? 'primary-fill' : 'bg-raised text-ink'}`}
    >
      {children}
    </button>
  );
}

function RoundAction({ label, onClick, href, to, children, tone = 'plain' }: { label: string; onClick?: () => void; href?: string; to?: string; children: ReactNode; tone?: 'plain' | 'on' }) {
  const look = `press grid size-10 shrink-0 place-items-center rounded-full ${tone === 'on' ? 'bg-amber-400/20 text-amber-500' : 'bg-raised text-ink'}`;
  if (to) return <Link to={to} aria-label={label} className={look} onClick={(e) => e.stopPropagation()}>{children}</Link>;
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className={look} onClick={(e) => e.stopPropagation()}>{children}</a>;
  return (
    <button type="button" aria-label={label} className={look} onClick={(e) => { e.stopPropagation(); onClick?.(); }}>
      {children}
    </button>
  );
}

function EventCard({ event, institution, language, open, onToggle }: { event: StudentEvent; institution?: Institution; language: string; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const saved = useSettings((s) => s.studentSaved.includes(event.id));
  const toggleSaved = useSettings((s) => s.toggleStudentSaved);
  const start = new Date(event.start);
  const end = event.end ? new Date(event.end) : null;
  const clock = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' });
  const now = Date.now();
  const running = start.getTime() <= now && (end ? end.getTime() : start.getTime() + 2 * 3600_000) > now;
  const soon = !running && start.getTime() - now > 0 && start.getTime() - now < SOON_MS ? Math.round((start.getTime() - now) / 60_000) : null;
  const kind = kindOf(event);
  const KindIcon = kind ? KINDS[kind].icon : null;
  const arriveBy = start.getTime() - ARRIVE_EARLY_MS;
  const route =
    event.lat !== undefined && event.lon !== undefined
      ? `/routes?${new URLSearchParams({ view: 'plan', toLat: String(event.lat), toLon: String(event.lon), toName: event.place ?? event.title, ...(arriveBy > now ? { arriveBy: String(arriveBy) } : {}) })}&start=1`
      : null;
  const multiDay = end && !event.allDay && dayStart(end) !== dayStart(start);
  const sourceLabel = event.source === 'kide' ? 'Kide.app' : event.source === 'university' ? (institution?.short ?? t('student.university')) : event.source === 'city' ? t('student.cityCalendar') : t('student.students');

  return (
    <article className={`overflow-hidden rounded-[20px] transition-colors ${open ? 'bg-raised' : ''}`}>
      <div role="button" tabIndex={0} aria-expanded={open} onClick={onToggle} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onToggle()} className="press flex cursor-pointer gap-3 px-3 py-3">
        <div className="w-[3.4rem] shrink-0 pt-0.5 text-center">
          <div className={`tabular leading-none font-bold ${event.allDay ? 'text-[13px]' : 'text-[17px]'}`}>{event.allDay ? t('student.allDay') : clock.format(start)}</div>
          {end && !multiDay && !event.allDay && <div className="tabular mt-1 text-[12px] text-muted">{clock.format(end)}</div>}
          {multiDay && <div className="mt-1 text-[11.5px] text-muted">{new Intl.DateTimeFormat(language, { day: 'numeric', month: 'numeric' }).format(end)}</div>}
        </div>
        <div className="min-w-0 flex-1">
          {(running || soon !== null) && (
            <span className={`mb-1 inline-flex items-center gap-1.5 text-[12px] font-bold ${running ? 'text-rose-500' : 'text-primary'}`}>
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" />
                <span className="relative inline-flex size-1.5 rounded-full bg-current" />
              </span>
              {running ? t('student.now') : t('student.inMinutes', { count: soon ?? 0 })}
            </span>
          )}
          <h3 className={`${open ? '' : 'line-clamp-2'} text-[15.5px] leading-snug font-semibold`}>{event.title}</h3>
          {(event.place || event.organizer) && (
            <p className="mt-1 flex items-center gap-1 text-[13px] text-muted">
              <MapPin className="size-3.5 shrink-0" />
              <span className="truncate">{[event.place, event.organizer && event.organizer !== event.place ? event.organizer : null].filter(Boolean).join(' · ')}</span>
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {institution && (
              <span className="inline-flex h-5.5 items-center gap-1 rounded-full px-2 text-[11px] font-bold text-white" style={{ background: INSTITUTION_COLORS[institution.type] }}>
                <GraduationCap className="size-3" />
                {institution.short}
              </span>
            )}
            {kind && KindIcon && (
              <span className="inline-flex h-5.5 items-center gap-1 rounded-full bg-primary-soft px-2 text-[11px] font-semibold text-primary">
                <KindIcon className="size-3" />
                {t(`student.kind.${kind}`)}
              </span>
            )}
            {!!event.languages?.length && (
              <span className="inline-flex h-5.5 items-center gap-1 rounded-full bg-raised px-2 text-[11px] font-bold tracking-wide text-muted">
                <Languages className="size-3" />
                {event.languages.map((code) => languageName(code, language)).join(' · ')}
              </span>
            )}
            {saved && <Star className="size-3.5 text-amber-500" fill="currentColor" />}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          <RoundAction label={t('student.toCalendar')} onClick={() => downloadIcs(event, t('student.reminder', { title: event.title }))}>
            <BellPlus className="size-[18px]" />
          </RoundAction>
          {route && (
            <RoundAction label={t('spot.route')} to={route}>
              <Navigation className="size-[18px]" />
            </RoundAction>
          )}
        </div>
      </div>
      {open && (
        <div className="px-3 pb-3.5 pl-[4.9rem]">
          {event.signUp && (
            <p className="mb-2.5 inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-[12.5px] font-semibold text-amber-700 dark:text-amber-300">
              <ClipboardCheck className="size-4" />
              {t('student.signUp')}
            </p>
          )}
          {event.description && <RichText text={event.description} className="mb-3 text-[14px] leading-relaxed text-muted" />}
          {event.placeDetail && <p className="mb-3 text-[13px] text-muted">{event.placeDetail}</p>}
          <div className="flex flex-wrap gap-2">
            {event.url && (
              <a href={event.url} target="_blank" rel="noopener noreferrer" className="press primary-fill inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold">
                <ExternalLink className="size-4.5" />
                {event.source === 'kide' ? t('student.tickets') : t('student.openEvent')}
              </a>
            )}
            <button type="button" onClick={() => toggleSaved(event.id)} className={`press inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold ${saved ? 'bg-amber-400/20 text-amber-600 dark:text-amber-400' : 'bg-card'}`}>
              <Star className="size-4.5" fill={saved ? 'currentColor' : 'none'} />
              {saved ? t('student.saved') : t('student.save')}
            </button>
            <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer" className="press inline-flex h-10 items-center gap-2 rounded-full bg-card px-4 text-[14px] font-semibold">
              <CalendarPlus className="size-4.5" />
              Google
            </a>
          </div>
          <p className="mt-2.5 text-[12px] text-muted">{t('student.sourceOf', { source: sourceLabel })}</p>
        </div>
      )}
    </article>
  );
}

export function StudentEvents({ events, loading, institutions, active, language }: { events: StudentEvent[]; loading: boolean; institutions: Map<string, Institution>; active: string[]; language: string }) {
  const { t } = useTranslation();
  const saved = useSettings((s) => s.studentSaved);
  const [when, setWhen] = useState<When>('all');
  const [kind, setKind] = useState<Kind | null>(null);
  const [spoken, setSpoken] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [allDays, setAllDays] = useState(false);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return events
      .filter((event) => !active.length || !event.institution || active.includes(event.institution))
      .filter((event) => inWindow(event, when, saved))
      .filter((event) => !kind || kindOf(event) === kind)
      .filter((event) => !spoken || !!event.languages?.includes(spoken))
      .filter((event) => !words || `${event.title} ${event.place ?? ''} ${event.organizer ?? ''} ${event.description ?? ''}`.toLowerCase().includes(words));
  }, [events, active, when, saved, kind, spoken, query]);
  const spokenHere = useMemo(() => SPOKEN.filter((code) => events.some((event) => event.languages?.includes(code))), [events]);

  const kinds = useMemo(() => KIND_ORDER.filter((k) => events.some((event) => kindOf(event) === k)), [events]);

  const days = useMemo(() => {
    const groups = new Map<number, StudentEvent[]>();
    const today = dayStart(new Date());
    for (const event of shown) {
      const key = Math.max(today, dayStart(new Date(event.start)));
      const list = groups.get(key);
      if (list) list.push(event);
      else groups.set(key, [event]);
    }
    return [...groups.entries()];
  }, [shown]);

  const dayTitle = (key: number) => {
    const today = dayStart(new Date());
    const date = new Date(key);
    const full = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
    if (key === today) return [t('student.today'), full];
    if (key === today + 86400_000) return [t('student.tomorrow'), full];
    return [full, ''];
  };

  const visible = allDays ? days : days.slice(0, FIRST_DAYS);
  const hidden = days.slice(visible.length).reduce((sum, [, list]) => sum + list.length, 0);

  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-[19px] font-bold">{t('student.events')}</h2>
        {!loading && <span className="tabular text-[13px] text-muted">{t('student.count', { count: shown.length })}</span>}
      </div>

      <label className="mb-2.5 flex h-11 items-center gap-2.5 rounded-full bg-raised px-4">
        <Search className="size-4.5 shrink-0 text-(--muted-icon)" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('student.searchEvents')} className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted" />
        {query && (
          <button type="button" aria-label={t('common.close')} onClick={() => setQuery('')} className="press -mr-1 grid size-7 place-items-center rounded-full">
            <X className="size-4" />
          </button>
        )}
      </label>

      <div className="-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
        {WHEN.map((value) => (
          <Chip key={value} active={when === value} onClick={() => setWhen(value)}>
            {value === 'saved' && <Star className="size-4" fill={when === value ? 'currentColor' : 'none'} />}
            {t(`student.when.${value}`)}
          </Chip>
        ))}
      </div>
      {spokenHere.length > 1 && (
        <div className="-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
          {spokenHere.map((code) => (
            <Chip key={code} active={spoken === code} onClick={() => setSpoken(spoken === code ? null : code)}>
              <Languages className="size-4" />
              {t(`student.spoken.${code}`)}
            </Chip>
          ))}
        </div>
      )}
      {kinds.length > 1 && (
        <div className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
          {kinds.map((value) => {
            const Icon = KINDS[value].icon;
            return (
              <Chip key={value} active={kind === value} onClick={() => setKind(kind === value ? null : value)}>
                <Icon className="size-4" />
                {t(`student.kind.${value}`)}
              </Chip>
            );
          })}
        </div>
      )}

      {loading && !events.length ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-[20px] bg-raised" />
          ))}
        </div>
      ) : !shown.length ? (
        <p className="rounded-[20px] bg-raised px-4 py-5 text-center text-[14px] text-muted">{when === 'saved' ? t('student.noSaved') : t('student.noEvents')}</p>
      ) : (
        <div className="space-y-4">
          {visible.map(([key, list]) => {
            const [title, detail] = dayTitle(key);
            return (
              <div key={key}>
                <div className="sticky top-0 z-10 -mx-1 mb-1 flex items-baseline gap-2 bg-(--bg) px-2 py-1.5">
                  <span className="text-[15px] font-bold first-letter:uppercase">{title}</span>
                  {detail && <span className="text-[13px] text-muted first-letter:uppercase">{detail}</span>}
                  <span className="tabular ml-auto text-[12px] text-muted">{list.length}</span>
                </div>
                <div className="surface-card divide-y divide-(--hairline) overflow-hidden rounded-[22px]">
                  {list.map((event) => {
                    const id = `${event.source}-${event.id}`;
                    return (
                      <EventCard
                        key={id}
                        event={event}
                        institution={event.institution ? institutions.get(event.institution) : undefined}
                        language={language}
                        open={opened === id}
                        onToggle={() => setOpened(opened === id ? null : id)}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
          {hidden > 0 && (
            <button type="button" onClick={() => setAllDays(true)} className="press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-raised text-[15px] font-semibold">
              {t('student.showMore', { count: hidden })}
              <ChevronDown className="size-4.5" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
