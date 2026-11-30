import { Construction, Info, MapPin, OctagonX, TriangleAlert } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { useSheetSnap } from '@/components/Panel';
import { BackButton, Card, Message, RowSkeleton } from '@/components/ui';
import { shownRestrictions, signPoint, type RoadEvent, type RoadEventKind } from '@/core/roadEvents';
import { translateText } from '@/core/translate';
import { useRoadEvents } from '@/data/hooks';
import { useUi } from '@/state/ui';

const EVENT_ZOOM = 14;

export const ROAD_EVENT_STYLE: Record<RoadEventKind, { icon: typeof Construction; tone: string; soft: string; text: string }> = {
  closure: { icon: OctagonX, tone: 'bg-red-600', soft: 'bg-red-500/12', text: 'text-red-600 dark:text-red-400' },
  accident: { icon: TriangleAlert, tone: 'bg-red-600', soft: 'bg-red-500/12', text: 'text-red-600 dark:text-red-400' },
  roadwork: { icon: Construction, tone: 'bg-orange-600', soft: 'bg-orange-500/12', text: 'text-orange-600 dark:text-orange-400' },
  notice: { icon: Info, tone: 'bg-amber-500', soft: 'bg-amber-500/14', text: 'text-amber-700 dark:text-amber-400' },
};

function Described({ text }: { text: string }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language.slice(0, 2);
  const [original, setOriginal] = useState(false);
  const translated = useQuery({
    queryKey: ['translate', 'fi', language, text],
    queryFn: ({ signal }) => translateText(text, 'fi', language, signal),
    enabled: language !== 'fi',
    staleTime: Infinity,
    retry: false,
  });
  const shown = !original && translated.data ? translated.data : text;
  return (
    <div className="px-1">
      <p lang={shown === text ? 'fi' : language} className="text-[15.5px] leading-relaxed whitespace-pre-line">
        {shown}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
        {translated.data ? (
          <>
            <span>{original ? t('road.originalFi') : t('road.translated')}</span>
            <button type="button" onClick={() => setOriginal(!original)} className="font-semibold text-primary">
              {original ? t('road.showTranslation') : t('road.showOriginal')}
            </button>
          </>
        ) : (
          <span>{t('road.original')}</span>
        )}
      </p>
    </div>
  );
}

export function useRoadTitle() {
  const { t } = useTranslation();
  return (event: RoadEvent) => {
    const road = event.road ? t('road.number', { number: event.road }) : '';
    return [road, event.name].filter(Boolean).join(' ') || event.towns.join(', ') || t(`road.kinds.${event.kind}`);
  };
}

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-start gap-3 px-4 py-3">
      <span className="mt-0.5 shrink-0 text-(--muted-icon)">{icon}</span>
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </div>
  );
}

export function RoadEventPage() {
  const { t, i18n } = useTranslation();
  const { id = '' } = useParams();
  useSheetSnap('peek');
  const setFocus = useUi((s) => s.setFocus);
  const flyTo = useUi((s) => s.flyTo);
  const { data, isLoading } = useRoadEvents();
  const event = data?.events.find((candidate) => candidate.id === id);
  const title = useRoadTitle();

  useEffect(() => {
    setFocus({ roadEvents: true, roadEventId: id });
    return () => setFocus({});
  }, [id, setFocus]);
  const sign = event ? signPoint(event) : null;
  useEffect(() => {
    if (sign) flyTo({ lon: sign[0], lat: sign[1], zoom: EVENT_ZOOM });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.id, flyTo]);

  if (!event) {
    return (
      <>
        <BackButton />
        {isLoading ? <RowSkeleton /> : <Message>{t('road.missing')}</Message>}
      </>
    );
  }

  const { icon: Icon, tone } = ROAD_EVENT_STYLE[event.kind];
  const format = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Helsinki' }).format(new Date(iso));
  const restrictions = shownRestrictions(event);

  const { soft, text: tint } = ROAD_EVENT_STYLE[event.kind];
  const when = event.start || event.end ? (event.end ? t('road.period', { from: event.start ? format(event.start) : '…', to: format(event.end) }) : t('road.since', { from: format(event.start!) })) : '';
  const main = restrictions[0];
  return (
    <>
      <div data-sheet-drag className="mb-4 flex touch-none items-start gap-3">
        <BackButton />
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="text-[23px] leading-[1.15] font-bold tracking-[-0.015em] text-balance">{title(event)}</h1>
          <p className="mt-1 text-[14px] text-muted">{[t(`road.kinds.${event.kind}`), event.towns.join(', ')].filter(Boolean).join(' · ')}</p>
        </div>
      </div>

      <div className={`mb-4 rounded-[20px] p-4 ${soft}`}>
        <div className="flex items-center gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full text-white ${tone}`}>
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <p className={`text-[16px] leading-snug font-bold ${tint}`}>{main ? t(`road.r.${main.t}`, { v: main.v, u: main.u }) : t(`road.kinds.${event.kind}`)}</p>
            {when && <p className="text-[14px] text-muted">{when}</p>}
          </div>
        </div>
        {event.now === false && <p className="mt-3 text-[14px] font-medium text-muted">{t('road.notNow')}</p>}
        {restrictions.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {restrictions.slice(1).map((r) => (
              <span key={r.t} className="rounded-full bg-card/70 px-3 py-1 text-[13.5px] font-semibold">
                {t(`road.r.${r.t}`, { v: r.v, u: r.u })}
              </span>
            ))}
          </div>
        )}
      </div>

      {event.fi && (
        <div className="mb-4">
          <Described text={event.fi} />
        </div>
      )}

      {event.where && (
        <Card className="mb-1">
          <Row icon={<MapPin className="size-5" />}>
            <span className="block text-[13px] text-muted">{t('road.where')}</span>
            <span lang="fi">{event.where}</span>
          </Row>
        </Card>
      )}
      <p className="mt-3 px-1 text-center text-[13px] text-muted">{t('road.source')}</p>
    </>
  );
}
