import { BadgeCheck, Camera, Check, ChevronLeft, Clock, Globe, Loader2, Mail, Phone, Text, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DAYS, openingHoursOf, sendContribution, shrinkPhoto, webLink, type Day, type DayHours } from '@/core/community';

const MAX_PHOTOS = 3;
const MAX_DESCRIPTION = 1500;

const startingWeek = (): Record<Day, DayHours> =>
  Object.fromEntries(DAYS.map((day, i) => [day, { open: i < 5, from: '09:00', to: i < 5 ? '17:00' : '15:00' }])) as Record<Day, DayHours>;

function Switch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={onChange} aria-label={label} className="peer sr-only" />
      <span className="relative h-7 w-12 rounded-full bg-raised transition-colors peer-checked:bg-primary-strong peer-focus-visible:outline-2 peer-focus-visible:outline-primary after:absolute after:top-[3px] after:left-[3px] after:h-[22px] after:w-[26px] after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-[16px]" />
    </label>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="mb-3 overflow-hidden rounded-[20px] surface-card [&>*+*]:border-t [&>*+*]:border-(--hairline)">{children}</div>;
}

function Row({ icon, children, top = false }: { icon: ReactNode; children: ReactNode; top?: boolean }) {
  return (
    <div className={`flex min-h-14 gap-3 px-4 py-2 focus-within:bg-raised/50 ${top ? 'items-start' : 'items-center'}`}>
      <span className={`shrink-0 text-(--muted-icon) ${top ? 'pt-2.5' : ''}`}>{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const bare = 'w-full bg-transparent py-2 text-[16px] text-ink placeholder:text-muted outline-none';
const clock = 'tabular-nums w-[4.9rem] rounded-full bg-raised px-3 py-1.5 text-center text-[15px] outline-none focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-datetime-edit]:mx-auto';

export function PlaceInfoForm({ place, name, lat, lon, onClose }: { place: string; name: string; lat?: number; lon?: number; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [knowHours, setKnowHours] = useState(false);
  const [week, setWeek] = useState(startingWeek);
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [email, setEmail] = useState('');
  const [owner, setOwner] = useState(false);
  const [company, setCompany] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed' | 'empty'>('idle');

  const dayName = (index: number) => new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(new Date(2024, 0, 1 + index));
  const setDay = (day: Day, change: Partial<DayHours>) => setWeek((current) => ({ ...current, [day]: { ...current[day], ...change } }));

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX_PHOTOS - photos.length;
    const picked = [...files].filter((file) => file.type.startsWith('image/')).slice(0, room);
    const shrunk = await Promise.all(picked.map((file) => shrinkPhoto(file).catch(() => null)));
    setPhotos((current) => [...current, ...shrunk.filter((photo): photo is string => !!photo)].slice(0, MAX_PHOTOS));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const hours = knowHours ? openingHoursOf(week) : undefined;
    if (!hours && !description.trim() && !phone.trim() && !website.trim() && !photos.length) {
      setState('empty');
      return;
    }
    setState('sending');
    try {
      await sendContribution({
        place,
        name,
        lat,
        lon,
        hours,
        description: description.trim() || undefined,
        phone: phone.trim() || undefined,
        website: webLink(website) || undefined,
        email: email.trim() || undefined,
        owner,
        photos,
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
        <h2 className="text-[20px] leading-tight font-bold tracking-[-0.01em]">{t('contribute.title')}</h2>
        <p className="mt-0.5 truncate text-[14px] text-muted">{name}</p>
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
          <p className="text-[18px] font-semibold">{t('contribute.thanks')}</p>
          <p className="mt-1.5 max-w-xs text-[14px] text-muted">{t('contribute.moderated')}</p>
          <button type="button" onClick={onClose} className="press mt-6 h-12 rounded-full bg-raised px-7 font-semibold">
            {t('common.back')}
          </button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="pb-4">
      {header}

      <Group>
        <Row icon={<Clock className="size-5" />}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[16px]">{t('contribute.knowHours')}</span>
            <Switch checked={knowHours} onChange={() => setKnowHours((value) => !value)} label={t('contribute.knowHours')} />
          </div>
        </Row>
        {knowHours &&
          DAYS.map((day, i) => (
            <div key={day} className="flex min-h-13 items-center gap-3 px-4 py-2">
              <span className="w-9 shrink-0 text-[15px] font-semibold first-letter:uppercase">{dayName(i)}</span>
              <Switch checked={week[day].open} onChange={() => setDay(day, { open: !week[day].open })} label={dayName(i)} />
              {week[day].open ? (
                <span className="ml-auto flex items-center gap-1.5">
                  <input type="time" value={week[day].from} onChange={(e) => setDay(day, { from: e.target.value })} className={clock} />
                  <span className="text-muted">–</span>
                  <input type="time" value={week[day].to} onChange={(e) => setDay(day, { to: e.target.value })} className={clock} />
                </span>
              ) : (
                <span className="ml-auto text-[15px] text-muted">{t('contribute.closed')}</span>
              )}
            </div>
          ))}
      </Group>

      <Group>
        <Row icon={<Text className="size-5" />} top>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, MAX_DESCRIPTION))}
            rows={3}
            placeholder={`${t('contribute.description')}: ${t('contribute.descriptionHint').toLowerCase()}`}
            className={`${bare} resize-none leading-snug`}
          />
        </Row>
      </Group>

      <Group>
        <Row icon={<Phone className="size-5" />}>
          <input type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('contribute.phone')} className={bare} />
        </Row>
        <Row icon={<Globe className="size-5" />}>
          <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} onBlur={() => setWebsite(webLink(website))} placeholder={t('contribute.website')} className={bare} />
        </Row>
      </Group>

      <div className="mb-3 flex gap-2 overflow-x-auto px-0.5 py-0.5">
        {photos.map((photo, i) => (
          <div key={i} className="relative size-[5.5rem] shrink-0 overflow-hidden rounded-[18px] bg-raised">
            <img src={photo} alt="" className="size-full object-cover" />
            <button
              type="button"
              aria-label={t('contribute.removePhoto')}
              onClick={() => setPhotos((current) => current.filter((_, j) => j !== i))}
              className="press absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/55 text-white"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <label className={`press flex shrink-0 cursor-pointer items-center gap-3 rounded-[18px] surface-card ${photos.length ? 'size-[5.5rem] justify-center' : 'h-[5.5rem] w-full px-4'}`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
              <Camera className="size-5" />
            </span>
            {!photos.length && (
              <span className="min-w-0">
                <span className="block font-semibold">{t('contribute.addPhoto')}</span>
                <span className="block text-[13px] text-muted">{t('contribute.photosUpTo', { count: MAX_PHOTOS })}</span>
              </span>
            )}
            <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => void addPhotos(e.target.files)} />
          </label>
        )}
      </div>

      <Group>
        <Row icon={<Mail className="size-5" />}>
          <input type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('contribute.email')} className={bare} />
        </Row>
        <Row icon={<BadgeCheck className="size-5" />}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[16px]">{t('contribute.owner')}</span>
            <Switch checked={owner} onChange={() => setOwner((value) => !value)} label={t('contribute.owner')} />
          </div>
        </Row>
      </Group>
      <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} className="absolute -left-[9999px] h-px w-px opacity-0" />

      {state === 'failed' && <p className="mb-3 px-1 text-center text-[14px] font-medium text-rose-600 dark:text-rose-400">{t('contribute.failed')}</p>}
      {state === 'empty' && <p className="mb-3 px-1 text-center text-[14px] font-medium text-rose-600 dark:text-rose-400">{t('contribute.empty')}</p>}
      <button type="submit" disabled={state === 'sending'} className="press primary-fill mt-1 flex h-13 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-70">
        {state === 'sending' && <Loader2 className="size-5 animate-spin" />}
        {state === 'sending' ? t('contribute.sending') : t('contribute.send')}
      </button>
      <p className="mt-3 px-4 text-center text-[13px] text-muted">{t('contribute.moderated')}</p>
    </form>
  );
}
