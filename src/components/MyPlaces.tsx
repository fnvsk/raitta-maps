import {
  BriefcaseBusiness,
  Car,
  ChevronDown,
  Coffee,
  Dumbbell,
  GraduationCap,
  Heart,
  House,
  type LucideIcon,
  MapPin,
  Pencil,
  Plus,
  School,
  ShoppingBasket,
  Star,
  Trash2,
  TreePine,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { nameOfPoint } from '@/core/geocode';
import { type MyPlace, type MyPlaceKind, useSettings } from '@/state/settings';
import { useUi } from '@/state/ui';

const OWNER = 'my-place:';
const EDITOR_OWNER = 'my-place-editor';
const COLLAPSED_CHIPS = 4;
const COLLAPSED_ROWS = 3;

export const MY_PLACE_ICONS: Record<string, LucideIcon> = {
  house: House,
  briefcase: BriefcaseBusiness,
  school: School,
  study: GraduationCap,
  gym: Dumbbell,
  heart: Heart,
  star: Star,
  shop: ShoppingBasket,
  coffee: Coffee,
  food: Utensils,
  park: TreePine,
  car: Car,
  people: Users,
  pin: MapPin,
};

export const MY_PLACE_COLORS = ['#2478F2', '#8B5CF6', '#F97316', '#22A06B', '#E5487D', '#0EA5B7', '#D99A1E', '#6B7280'];

const DEFAULT_ICON: Record<MyPlaceKind, string> = { home: 'house', work: 'briefcase', custom: 'pin' };
const DEFAULT_COLOR: Record<MyPlaceKind, string> = { home: '#2478F2', work: '#8B5CF6', custom: '#F97316' };

export const placeIcon = (place: Pick<MyPlace, 'kind' | 'icon'>) => MY_PLACE_ICONS[place.icon ?? DEFAULT_ICON[place.kind]] ?? MapPin;
export const placeColor = (place: Pick<MyPlace, 'kind' | 'color'>) => place.color ?? DEFAULT_COLOR[place.kind];

export function myPlaceLabel(place: MyPlace, t: (key: string) => string) {
  return place.label?.trim() || (place.kind === 'custom' ? place.name : t(`myPlaces.${place.kind}`));
}

interface Draft {
  id: string;
  kind: MyPlaceKind;
  label: string;
  icon: string;
  color: string;
  name: string;
  point: { lat: number; lon: number } | null;
  existing: boolean;
}

const useEditor = create<{ draft: Draft | null; open: boolean }>(() => ({ draft: null, open: false }));

function draftOf(place: MyPlace | null, kind: MyPlaceKind = 'custom'): Draft {
  if (place) return { id: place.id, kind: place.kind, label: place.label ?? '', icon: place.icon ?? DEFAULT_ICON[place.kind], color: placeColor(place), name: place.name, point: { lat: place.lat, lon: place.lon }, existing: true };
  return { id: kind === 'custom' ? `custom-${Date.now().toString(36)}` : kind, kind, label: '', icon: DEFAULT_ICON[kind], color: DEFAULT_COLOR[kind], name: '', point: null, existing: false };
}

export function editMyPlace(place: MyPlace | null, kind: MyPlaceKind = 'custom') {
  useEditor.setState({ draft: draftOf(place, kind), open: true });
}

function pickHint(kind: MyPlaceKind, t: (key: string) => string) {
  return t(kind === 'home' ? 'myPlaces.pickHome' : kind === 'work' ? 'myPlaces.pickWork' : 'myPlaces.pickCustom');
}

export function useMyPlacePick() {
  const { t } = useTranslation();
  const saveMyPlace = useSettings((s) => s.saveMyPlace);
  const mapPick = useUi((s) => s.mapPick);
  const handled = useRef(mapPick?.key ?? 0);
  const pending = useRef<{ kind: MyPlaceKind; id: string } | null>(null);

  useEffect(() => {
    if (!mapPick || mapPick.active || mapPick.key === handled.current) return;
    handled.current = mapPick.key;
    const wanted = pending.current;
    pending.current = null;
    if (!wanted || mapPick.owner !== OWNER + wanted.id || !mapPick.point) return;
    const point = mapPick.point;
    const place: MyPlace = { id: wanted.id, kind: wanted.kind, name: '', lat: point.lat, lon: point.lon };
    saveMyPlace(place);
    void nameOfPoint(point)
      .then((name) => saveMyPlace({ ...place, name }))
      .catch(() => undefined);
  }, [mapPick, saveMyPlace]);

  return (kind: MyPlaceKind) => {
    pending.current = { kind, id: kind };
    useUi.getState().startMapPick({ hint: pickHint(kind, t), owner: OWNER + kind });
  };
}

function Chip({ place, kind, editing, onClick }: { place?: MyPlace; kind: MyPlaceKind; editing: boolean; onClick: () => void }) {
  const { t } = useTranslation();
  const Icon = placeIcon(place ?? { kind });
  const color = placeColor(place ?? { kind });
  return (
    <button type="button" onClick={onClick} className="press surface relative flex h-11 shrink-0 items-center gap-2 rounded-full pr-4 pl-1.5">
      <span className="grid size-8 place-items-center rounded-full" style={{ background: `${color}24`, color }}>
        <Icon className="size-[17px]" />
      </span>
      <span className="flex flex-col items-start leading-tight">
        <span className="max-w-[9rem] truncate text-[14px] font-semibold">{place ? myPlaceLabel(place, t) : t(`myPlaces.${kind}`)}</span>
        {!place && <span className="text-[11.5px] text-muted">{t('myPlaces.setHint')}</span>}
      </span>
      {editing && place && (
        <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-primary text-white shadow">
          <Pencil className="size-3" />
        </span>
      )}
    </button>
  );
}

export function MyPlaces() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const places = useSettings((s) => s.myPlaces);
  const setRouteEnd = useUi((s) => s.setRouteEnd);
  const pick = useMyPlacePick();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const home = places.find((place) => place.kind === 'home');
  const work = places.find((place) => place.kind === 'work');
  const custom = places.filter((place) => place.kind === 'custom');
  const shownCustom = expanded ? custom : custom.slice(0, Math.max(0, COLLAPSED_CHIPS - 2));
  const hidden = custom.length - shownCustom.length;

  const open = (place: MyPlace | undefined, kind: MyPlaceKind) => {
    if (editing) return editMyPlace(place ?? null, kind);
    if (!place) return pick(kind);
    setRouteEnd({ role: 'to', name: myPlaceLabel(place, t), point: { lat: place.lat, lon: place.lon } });
    navigate('/routes?view=plan');
  };

  return (
    <div className="mb-3">
      <div className={`-mx-4 flex gap-2 px-4 pt-1 pb-1 ${expanded ? 'flex-wrap' : 'overflow-x-auto [scrollbar-width:none]'}`}>
        <Chip kind="home" place={home} editing={editing} onClick={() => open(home, 'home')} />
        <Chip kind="work" place={work} editing={editing} onClick={() => open(work, 'work')} />
        {shownCustom.map((place) => (
          <Chip key={place.id} kind="custom" place={place} editing={editing} onClick={() => open(place, 'custom')} />
        ))}
        {hidden > 0 && (
          <button type="button" onClick={() => setExpanded(true)} className="press surface h-11 shrink-0 rounded-full px-4 text-[14px] font-semibold text-primary">
            {t('myPlaces.more', { count: hidden })}
          </button>
        )}
        <button type="button" aria-label={t('myPlaces.add')} onClick={() => editMyPlace(null)} className="press surface grid size-11 shrink-0 place-items-center rounded-full text-primary">
          <Plus className="size-5" />
        </button>
        {places.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setEditing((value) => !value);
              setExpanded(!editing);
            }}
            className={`press h-11 shrink-0 rounded-full px-4 text-[14px] font-semibold ${editing ? 'primary-fill' : 'surface text-muted'}`}
          >
            {editing ? t('myPlaces.done') : t('myPlaces.manage')}
          </button>
        )}
      </div>
    </div>
  );
}

export function MyPlacesList() {
  const { t } = useTranslation();
  const places = useSettings((s) => s.myPlaces);
  const [expanded, setExpanded] = useState(false);
  if (!places.length) return null;
  const shown = expanded ? places : places.slice(0, COLLAPSED_ROWS);
  return (
    <section className="mb-4">
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="text-[13px] font-semibold text-muted">{t('myPlaces.title')}</h3>
        <button type="button" onClick={() => editMyPlace(null)} className="press flex items-center gap-1 text-[13px] font-semibold text-primary">
          <Plus className="size-4" />
          {t('myPlaces.add')}
        </button>
      </div>
      <div className="surface divide-y divide-(--hairline) overflow-hidden rounded-[20px]">
        {shown.map((place) => {
          const Icon = placeIcon(place);
          const color = placeColor(place);
          return (
            <button key={place.id} type="button" onClick={() => editMyPlace(place)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-raised">
              <span className="grid size-9 shrink-0 place-items-center rounded-full" style={{ background: `${color}24`, color }}>
                <Icon className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{myPlaceLabel(place, t)}</span>
                {place.name && <span className="block truncate text-[13px] text-muted">{place.name}</span>}
              </span>
              <Pencil className="size-4 shrink-0 text-(--muted-icon)" />
            </button>
          );
        })}
        {places.length > COLLAPSED_ROWS && (
          <button type="button" onClick={() => setExpanded((value) => !value)} className="flex w-full items-center justify-center gap-1.5 py-2.5 text-[14px] font-semibold text-primary">
            {expanded ? t('myPlaces.showLess') : t('myPlaces.showAll', { count: places.length })}
            <ChevronDown className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      <p className="mt-1.5 px-1 text-[12px] text-muted">{t('myPlaces.onlyHere')}</p>
    </section>
  );
}

export function MyPlaceEditor() {
  const { t } = useTranslation();
  const { draft, open } = useEditor();
  const saveMyPlace = useSettings((s) => s.saveMyPlace);
  const removeMyPlace = useSettings((s) => s.removeMyPlace);
  const mapPick = useUi((s) => s.mapPick);
  const handled = useRef(mapPick?.key ?? 0);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!mapPick || mapPick.active || mapPick.key === handled.current) return;
    handled.current = mapPick.key;
    if (mapPick.owner !== EDITOR_OWNER) return;
    const current = useEditor.getState().draft;
    if (!current) return;
    const point = mapPick.point ?? current.point;
    useEditor.setState({ draft: { ...current, point }, open: true });
    if (!mapPick.point) return;
    void nameOfPoint(mapPick.point)
      .then((name) => {
        const latest = useEditor.getState().draft;
        if (latest && latest.id === current.id) useEditor.setState({ draft: { ...latest, name } });
      })
      .catch(() => undefined);
  }, [mapPick]);

  if (!open || !draft) return null;
  const update = (patch: Partial<Draft>) => useEditor.setState({ draft: { ...draft, ...patch } });
  const close = () => useEditor.setState({ open: false, draft: null });
  const Icon = MY_PLACE_ICONS[draft.icon] ?? MapPin;
  const fallbackName = draft.kind === 'custom' ? '' : t(`myPlaces.${draft.kind}`);

  const save = () => {
    if (!draft.point) {
      setMissing(true);
      return;
    }
    const label = draft.label.trim();
    saveMyPlace({
      id: draft.id,
      kind: draft.kind,
      label: label || undefined,
      name: draft.name,
      lat: draft.point.lat,
      lon: draft.point.lon,
      icon: draft.icon,
      color: draft.color,
    });
    close();
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 sm:items-center sm:p-6" onClick={close}>
      <div role="dialog" aria-modal="true" className="surface-sheet max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] p-5 sm:rounded-[28px]" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-full" style={{ background: `${draft.color}24`, color: draft.color }}>
            <Icon className="size-6" />
          </span>
          <h2 className="min-w-0 flex-1 truncate text-[20px] font-bold">{draft.existing ? t('myPlaces.editPlace') : t('myPlaces.newPlace')}</h2>
          <button type="button" aria-label={t('common.close')} onClick={close} className="press grid size-9 shrink-0 place-items-center rounded-full bg-raised">
            <X className="size-4.5" />
          </button>
        </div>

        <label className="mb-1.5 block px-1 text-[13px] font-semibold text-muted">{t('myPlaces.name')}</label>
        <input
          value={draft.label}
          onChange={(event) => update({ label: event.target.value.slice(0, 40) })}
          placeholder={fallbackName || t('myPlaces.namePlaceholder')}
          className="mb-4 h-12 w-full rounded-[16px] bg-raised px-4 text-[15px] outline-none"
        />

        <p className="mb-1.5 px-1 text-[13px] font-semibold text-muted">{t('myPlaces.icon')}</p>
        <div className="mb-4 grid grid-cols-7 gap-2">
          {Object.entries(MY_PLACE_ICONS).map(([id, Choice]) => (
            <button
              key={id}
              type="button"
              onClick={() => update({ icon: id })}
              className="press grid aspect-square place-items-center rounded-full"
              style={draft.icon === id ? { background: draft.color, color: '#fff' } : { background: 'var(--raised)' }}
            >
              <Choice className="size-[18px]" />
            </button>
          ))}
        </div>

        <p className="mb-1.5 px-1 text-[13px] font-semibold text-muted">{t('myPlaces.color')}</p>
        <div className="mb-4 grid grid-cols-8 gap-2">
          {MY_PLACE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              onClick={() => update({ color })}
              className="press aspect-square w-full rounded-full"
              style={{ background: color, boxShadow: draft.color === color ? `0 0 0 3px var(--card), 0 0 0 5px ${color}` : undefined }}
            />
          ))}
        </div>

        <p className="mb-1.5 px-1 text-[13px] font-semibold text-muted">{t('myPlaces.where')}</p>
        <div className="mb-1 flex items-center gap-3 rounded-[16px] bg-raised p-2 pl-4">
          <MapPin className="size-5 shrink-0 text-primary" />
          <span className={`min-w-0 flex-1 truncate text-[14px] ${draft.point ? '' : 'text-muted'}`}>{draft.point ? draft.name || t('plan.mapPoint') : t('myPlaces.notPicked')}</span>
          <button
            type="button"
            onClick={() => {
              setMissing(false);
              useEditor.setState({ open: false });
              useUi.getState().startMapPick({ hint: pickHint(draft.kind, t), owner: EDITOR_OWNER, start: draft.point ?? undefined });
            }}
            className="press h-9 shrink-0 rounded-full bg-card px-3.5 text-[13px] font-semibold text-primary"
          >
            {draft.point ? t('myPlaces.change') : t('myPlaces.pickOnMap')}
          </button>
        </div>
        {missing && <p className="px-1 text-[13px] font-medium text-rose-500">{t('myPlaces.needPoint')}</p>}

        <div className="mt-5 flex gap-2">
          {draft.existing && (
            <button
              type="button"
              onClick={() => {
                removeMyPlace(draft.id);
                close();
              }}
              className="press flex h-12 items-center justify-center gap-2 rounded-full bg-raised px-5 font-semibold text-rose-500"
            >
              <Trash2 className="size-4.5" />
              {t('myPlaces.remove')}
            </button>
          )}
          <button type="button" onClick={save} className="press primary-fill h-12 flex-1 rounded-full font-semibold">
            {t('myPlaces.save')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
