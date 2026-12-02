import { CalendarPlus, Check, ChevronLeft, Clock, Compass, GraduationCap, Link2, Loader2, Mail, MapPin, MapPinned, Text, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { useSheetSnap } from '@/components/Panel';
import { StudentEvents } from '@/components/StudentEvents';
import { BackButton, Card, Divided, SectionTitle, Toggle } from '@/components/ui';
import { webLink } from '@/core/community';
import { nameOfPoint } from '@/core/geocode';
import { distanceM } from '@/core/geo';
import { INSTITUTION_COLORS, regionCities, sendEvent, type Campus, type Institution } from '@/core/student';
import { useCampuses, useRegion, useStudentEvents } from '@/data/hooks';
import { useIsDesktop } from '@/theme';
import { useSettings } from '@/state/settings';
import { useUi } from '@/state/ui';

const STRIP_DAYS = 60;
const FIRST_TIME_MIN = 7 * 60;
const LAST_TIME_MIN = 23 * 60 + 30;
const TIME_STEP_MIN = 30;
const DURATIONS = [30, 60, 90, 120, 180, 240, 360];
const EVENT_LANGUAGES = ['fi', 'en', 'sv', 'ru'];

const dayKey = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function Badge({ institution }: { institution: Institution }) {
  return (
    <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-bold text-white" style={{ background: INSTITUTION_COLORS[institution.type] }}>
      <GraduationCap className="size-4" />
      {institution.short}
    </span>
  );
}

function Chip({ active, onClick, children, small = false }: { active: boolean; onClick: () => void; children: ReactNode; small?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`press inline-flex shrink-0 snap-start items-center gap-1.5 rounded-full font-semibold ${small ? 'h-9 px-3.5 text-[14px]' : 'h-10 px-4 text-[15px]'} ${active ? 'primary-fill' : 'bg-raised text-ink'}`}
    >
      {children}
    </button>
  );
}

function useCentered<T extends HTMLElement>(key: string) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [key]);
  return ref;
}

function DayStrip({ value, onChange, language }: { value: string; onChange: (day: string) => void; language: string }) {
  const { t } = useTranslation();
  const days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: STRIP_DAYS }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
  }, []);
  const ref = useCentered<HTMLDivElement>('days');
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'short' });
  const month = new Intl.DateTimeFormat(language, { month: 'long' });
  const picked = days.find((day) => dayKey(day) === value) ?? days[1];
  return (
    <div>
      <p className="mb-2 px-4 text-[13px] font-semibold text-muted first-letter:uppercase">
        {month.format(picked)} {picked.getFullYear()}
      </p>
      <div ref={ref} className="flex snap-x scroll-px-4 gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {days.map((day, i) => {
          const key = dayKey(day);
          const active = key === value;
          const label = i === 0 ? t('student.today') : i === 1 ? t('student.tomorrow') : weekday.format(day).replace('.', '');
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(key)}
              className={`press flex w-[3.7rem] shrink-0 snap-start flex-col items-center rounded-[16px] py-2 ${active ? 'primary-fill' : day.getDay() === 0 || day.getDay() === 6 ? 'bg-primary-soft text-ink' : 'bg-raised text-ink'}`}
            >
              <span className={`max-w-full truncate px-1 text-[11.5px] font-semibold first-letter:uppercase ${active ? 'opacity-90' : 'text-muted'}`}>{label}</span>
              <span className="tabular mt-0.5 text-[19px] leading-none font-bold">{day.getDate()}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TimeStrip({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  const times = useMemo(() => {
    const list: number[] = [];
    for (let m = FIRST_TIME_MIN; m <= LAST_TIME_MIN; m += TIME_STEP_MIN) list.push(m);
    return list;
  }, []);
  const ref = useCentered<HTMLDivElement>('times');
  return (
    <div ref={ref} className="flex snap-x scroll-px-4 gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {times.map((minutes) => (
        <Chip key={minutes} small active={value === minutes} onClick={() => onChange(minutes)}>
          <span className="tabular">{clockOf(minutes)}</span>
        </Chip>
      ))}
    </div>
  );
}

function durationLabel(minutes: number, t: (key: string, options?: Record<string, unknown>) => string) {
  if (minutes < 60) return t('student.minutes', { count: minutes });
  const hours = minutes / 60;
  return t('student.hours', { count: hours });
}

function EventForm({ city, institutions, onClose }: { city: string; institutions: Institution[]; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const desktop = useIsDesktop();
  const [title, setTitle] = useState('');
  const [institution, setInstitution] = useState(institutions.length === 1 ? institutions[0].id : '');
  const [place, setPlace] = useState('');
  const [point, setPoint] = useState<{ lat: number; lon: number } | null>(null);
  const [date, setDate] = useState(() => dayKey(new Date(Date.now() + 86400_000)));
  const [from, setFrom] = useState(18 * 60);
  const [duration, setDuration] = useState<number | null>(120);
  const [languages, setLanguages] = useState<string[]>(['fi']);
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed' | 'missing'>('idle');

  const mapPick = useUi((s) => s.mapPick);
  const pickKey = useRef(mapPick?.key ?? 0);
  useEffect(() => {
    if (!mapPick || mapPick.active || mapPick.key === pickKey.current) return;
    pickKey.current = mapPick.key;
    if (!desktop) useUi.getState().setSnap('full');
    if (!mapPick.point) return;
    const picked = mapPick.point;
    setPoint(picked);
    void nameOfPoint(picked)
      .then((name) => setPlace((current) => current || name))
      .catch(() => undefined);
  }, [mapPick, desktop]);
  useEffect(() => () => useUi.getState().finishMapPick(null), []);

  const pickOnMap = () => {
    useUi.getState().startMapPick();
    if (!desktop) useUi.getState().setSnap('mini');
    if (point) useUi.getState().flyTo({ lat: point.lat, lon: point.lon, zoom: 16 });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (title.trim().length < 3 || !date) {
      setState('missing');
      return;
    }
    const [y, m, d] = date.split('-').map(Number);
    const start = new Date(y, m - 1, d, Math.floor(from / 60), from % 60);
    const end = duration ? new Date(start.getTime() + duration * 60_000) : null;
    setState('sending');
    try {
      await sendEvent({
        title: title.trim(),
        city,
        place: place.trim() || undefined,
        lat: point?.lat,
        lon: point?.lon,
        languages,
        institution: institution || undefined,
        description: description.trim() || undefined,
        url: webLink(url) || undefined,
        start: start.toISOString(),
        end: end?.toISOString(),
        email: email.trim() || undefined,
        language: i18n.language,
        company,
      });
      setState('sent');
    } catch {
      setState('failed');
    }
  };

  const header = (
    <div data-sheet-drag className="mb-4 flex touch-none items-center gap-3 px-1">
      <button type="button" aria-label={t('common.back')} onClick={onClose} className="press grid size-10 shrink-0 place-items-center rounded-full bg-raised">
        <ChevronLeft className="size-5" />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="text-[20px] leading-tight font-bold tracking-[-0.01em]">{t('student.addEvent')}</h2>
        <p className="mt-0.5 truncate text-[14px] text-muted">{city}</p>
      </div>
    </div>
  );

  if (state === 'sent') {
    return (
      <>
        {header}
        <div className="flex flex-col items-center px-4 py-8 text-center">
          <span className="mb-4 grid size-16 place-items-center rounded-full bg-success/15 text-success">
            <Check className="size-8" />
          </span>
          <p className="text-[18px] font-semibold">{t('student.thanks')}</p>
          <p className="mt-1.5 max-w-xs text-[14px] text-muted">{t('contribute.moderated')}</p>
          <button type="button" onClick={onClose} className="press mt-6 h-12 rounded-full bg-raised px-7 font-semibold">
            {t('common.back')}
          </button>
        </div>
      </>
    );
  }

  const endText = duration ? clockOf(from + duration) : null;
  const bare = 'w-full bg-transparent py-2 text-[16px] text-ink placeholder:text-muted outline-none';

  return (
    <form onSubmit={(event) => void submit(event)} className="pb-4">
      {header}

      <Card className="mb-3 overflow-hidden">
        <div className="flex min-h-14 items-center gap-3 px-4 py-2">
          <CalendarPlus className="size-5 shrink-0 text-(--muted-icon)" />
          <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 140))} placeholder={t('student.eventTitle')} className={`${bare} font-semibold`} />
        </div>
      </Card>

      <Card className="mb-3 overflow-hidden py-3">
        <DayStrip value={date} onChange={setDate} language={i18n.language} />
        <div className="mt-4 mb-2 flex items-center gap-2 px-4">
          <Clock className="size-4.5 text-(--muted-icon)" />
          <span className="text-[13px] font-semibold text-muted">{t('student.starts')}</span>
          <span className="tabular ml-auto text-[15px] font-bold">
            {clockOf(from)}
            {endText && <span className="font-semibold text-muted"> – {endText}</span>}
          </span>
        </div>
        <TimeStrip value={from} onChange={setFrom} />
        <p className="mt-4 mb-2 px-4 text-[13px] font-semibold text-muted">{t('student.duration')}</p>
        <div className="flex snap-x scroll-px-4 gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {DURATIONS.map((minutes) => (
            <Chip key={minutes} small active={duration === minutes} onClick={() => setDuration(minutes)}>
              {durationLabel(minutes, t)}
            </Chip>
          ))}
          <Chip small active={duration === null} onClick={() => setDuration(null)}>
            {t('student.unknownEnd')}
          </Chip>
        </div>
      </Card>

      <Card className="mb-3 overflow-hidden">
        <Divided>
          <div className="flex min-h-14 items-center gap-3 px-4 py-2">
            <MapPin className="size-5 shrink-0 text-(--muted-icon)" />
            <input value={place} onChange={(e) => setPlace(e.target.value.slice(0, 160))} placeholder={t('student.eventPlace')} className={bare} />
          </div>
          <div className="flex items-center gap-3 px-4 py-3">
            <MapPinned className={`size-5 shrink-0 ${point ? 'text-primary' : 'text-(--muted-icon)'}`} />
            <span className="min-w-0 flex-1 text-[14px] text-muted">{point ? t('student.pickedOnMap') : t('student.pickNote')}</span>
            {point && (
              <button type="button" aria-label={t('common.close')} onClick={() => setPoint(null)} className="press grid size-9 shrink-0 place-items-center rounded-full bg-raised">
                <X className="size-4" />
              </button>
            )}
            <button type="button" onClick={pickOnMap} className="press h-10 shrink-0 rounded-full bg-primary-soft px-4 text-[14px] font-semibold text-primary">
              {point ? t('student.repick') : t('student.pickOnMap')}
            </button>
          </div>
        </Divided>
      </Card>

      <div className="mb-3 flex items-center gap-2 overflow-x-auto px-0.5 py-0.5 [scrollbar-width:none]">
        <span className="shrink-0 pl-1 text-[13px] font-semibold text-muted">{t('student.language')}</span>
        {EVENT_LANGUAGES.map((code) => (
          <Chip key={code} small active={languages.includes(code)} onClick={() => setLanguages((list) => (list.includes(code) ? (list.length > 1 ? list.filter((c) => c !== code) : list) : [...list, code]))}>
            {code.toUpperCase()}
          </Chip>
        ))}
      </div>

      {institutions.length > 0 && (
        <div className="mb-3 flex gap-2 overflow-x-auto px-0.5 py-0.5 [scrollbar-width:none]">
          <Chip small active={!institution} onClick={() => setInstitution('')}>
            {t('student.anyone')}
          </Chip>
          {institutions.map((inst) => (
            <Chip key={inst.id} small active={institution === inst.id} onClick={() => setInstitution(inst.id)}>
              {inst.short}
            </Chip>
          ))}
        </div>
      )}

      <Card className="mb-3 overflow-hidden">
        <Divided>
          <div className="flex min-h-14 items-start gap-3 px-4 py-2">
            <Text className="mt-2.5 size-5 shrink-0 text-(--muted-icon)" />
            <textarea value={description} onChange={(e) => setDescription(e.target.value.slice(0, 1500))} rows={3} placeholder={t('student.eventAbout')} className={`${bare} resize-none leading-snug`} />
          </div>
          <div className="flex min-h-14 items-center gap-3 px-4 py-2">
            <Link2 className="size-5 shrink-0 text-(--muted-icon)" />
            <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => setUrl(webLink(url))} placeholder={t('student.eventLink')} className={bare} />
          </div>
          <div className="flex min-h-14 items-center gap-3 px-4 py-2">
            <Mail className="size-5 shrink-0 text-(--muted-icon)" />
            <input type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('contribute.email')} className={bare} />
          </div>
        </Divided>
      </Card>
      <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} className="absolute -left-[9999px] h-px w-px opacity-0" />

      {state === 'failed' && <p className="mb-3 px-1 text-center text-[14px] font-medium text-rose-600 dark:text-rose-400">{t('contribute.failed')}</p>}
      {state === 'missing' && <p className="mb-3 px-1 text-center text-[14px] font-medium text-rose-600 dark:text-rose-400">{t('student.missing')}</p>}
      <button type="submit" disabled={state === 'sending'} className="press primary-fill mt-1 flex h-13 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-70">
        {state === 'sending' && <Loader2 className="size-5 animate-spin" />}
        {state === 'sending' ? t('contribute.sending') : t('contribute.send')}
      </button>
      <p className="mt-3 px-4 text-center text-[13px] text-muted">{t('contribute.moderated')}</p>
    </form>
  );
}

export function StudentPage() {
  const { t, i18n } = useTranslation();
  useSheetSnap('half');
  const { data } = useCampuses();
  const { id: regionId, config } = useRegion();
  const location = useUi((s) => s.location);
  const flyTo = useUi((s) => s.flyTo);
  const student = useSettings((s) => s.student);
  const setStudent = useSettings((s) => s.setStudent);
  const picks = useSettings((s) => s.studentInstitutions);
  const setPicks = useSettings((s) => s.setStudentInstitutions);
  const meetStudent = useSettings((s) => s.meetStudent);
  const [adding, setAdding] = useState(false);
  useEffect(() => meetStudent(), [meetStudent]);
  const [params] = useSearchParams();
  const linkedInstitution = params.get('institution');
  useEffect(() => {
    if (linkedInstitution) useSettings.getState().setStudentInstitutions([linkedInstitution]);
  }, [linkedInstitution]);

  const cities = useMemo(() => regionCities(regionId, config.name), [regionId, config.name]);
  const campuses = useMemo(() => (data?.campuses ?? []).filter((campus) => cities.includes(campus.city)), [data, cities]);
  const institutions = useMemo(() => new Map((data?.institutions ?? []).map((inst) => [inst.id, inst])), [data]);
  const here = useMemo(() => [...new Set(campuses.map((c) => c.institution))].flatMap((id) => institutions.get(id) ?? []), [campuses, institutions]);
  const active = picks.filter((id) => here.some((inst) => inst.id === id));
  const shown = campuses
    .filter((campus) => !active.length || active.includes(campus.institution))
    .sort((a, b) => (location ? distanceM(location, a) - distanceM(location, b) : a.name.localeCompare(b.name)));
  const { events, loading } = useStudentEvents(regionId, cities, campuses);

  const toggle = (id: string) => setPicks(picks.includes(id) ? picks.filter((p) => p !== id) : [...picks, id]);
  const focusCampus = (campus: Campus) => flyTo({ lat: campus.lat, lon: campus.lon, zoom: 16 });
  const distance = (campus: Campus) => {
    if (!location) return null;
    const m = distanceM(location, campus);
    return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
  };

  if (adding) return <EventForm city={config.name} institutions={active.length ? here.filter((inst) => active.includes(inst.id)) : here} onClose={() => setAdding(false)} />;

  return (
    <>
      <div data-sheet-drag className="mb-4 flex touch-none items-start gap-3 px-1">
        <BackButton />
        <div className="min-w-0 flex-1">
          <h1 className="text-[23px] leading-[1.15] font-bold tracking-[-0.015em]">{t('student.title')}</h1>
          <p className="mt-1 text-[14px] text-muted">{[config.name, t('student.subtitle')].join(' · ')}</p>
        </div>
      </div>

      <Card className="mb-4 px-3">
        <Toggle label={t('student.onMap')} checked={student} onChange={() => setStudent(!student)} />
      </Card>

      {here.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2 px-0.5">
          {here.map((inst) => (
            <button
              key={inst.id}
              type="button"
              aria-pressed={active.includes(inst.id)}
              onClick={() => toggle(inst.id)}
              className={`press inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition-opacity ${active.length && !active.includes(inst.id) ? 'opacity-45' : ''}`}
              style={{ background: `${INSTITUTION_COLORS[inst.type]}22`, color: INSTITUTION_COLORS[inst.type] }}
            >
              <GraduationCap className="size-4" />
              {inst.short}
            </button>
          ))}
        </div>
      )}

      <button type="button" onClick={() => setAdding(true)} className="press mb-5 flex w-full items-center gap-3 rounded-[20px] bg-raised px-4 py-3.5 text-left">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
          <CalendarPlus className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t('student.addEvent')}</span>
          <span className="block text-[13px] text-muted">{t('student.addHint')}</span>
        </span>
      </button>

      <StudentEvents events={events} loading={loading} institutions={institutions} active={active} language={i18n.language} />

      <div className="mt-6">
        <SectionTitle>{t('student.campuses')}</SectionTitle>
      </div>
      <Card className="overflow-hidden">
        <Divided>
          {shown.map((campus) => {
            const inst = institutions.get(campus.institution);
            const plan = new URLSearchParams({ view: 'plan', toLat: String(campus.lat), toLon: String(campus.lon), toName: campus.name });
            const [type, id] = campus.osm?.split('/') ?? [];
            const card = type && id ? `/place/osm/${type}/${id}?${new URLSearchParams({ name: campus.name, cls: 'amenity', sub: 'university', lat: String(campus.lat), lon: String(campus.lon) })}` : null;
            const away = distance(campus);
            const label = (
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{campus.name}</span>
                <span className="block truncate text-[13px] text-muted">{[inst?.name, away].filter(Boolean).join(' · ')}</span>
              </span>
            );
            return (
              <div key={campus.id} className="flex items-center gap-3 px-4 py-3">
                {inst && <Badge institution={inst} />}
                {card ? (
                  <Link to={card} className="press flex min-w-0 flex-1" onClick={() => focusCampus(campus)}>
                    {label}
                  </Link>
                ) : (
                  <button type="button" className="press flex min-w-0 flex-1 text-left" onClick={() => focusCampus(campus)}>
                    {label}
                  </button>
                )}
                <Link to={`/routes?${plan}&start=1`} aria-label={t('spot.route')} className="press grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                  <Compass className="size-5" />
                </Link>
              </div>
            );
          })}
        </Divided>
      </Card>
      <p className="mt-4 px-1 text-center text-[12px] text-muted">{t('student.source')}</p>
    </>
  );
}
