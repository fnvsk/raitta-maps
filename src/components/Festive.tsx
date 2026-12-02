import { Snowflake, TreePine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '@/state/settings';
import { useUi } from '@/state/ui';
import { useIsDesktop } from '@/theme';

export function isFestiveSeason(now = new Date()) {
  const month = now.getMonth();
  const day = now.getDate();
  return month === 11 || (month === 0 && day < 10);
}

export function useFestive() {
  const festive = useSettings((s) => s.festive);
  return festive && isFestiveSeason();
}

export function Snowfall() {
  const festive = useFestive();
  const snow = useSettings((state) => state.snow);
  const covered = useUi((state) => state.snap === 'full');
  const desktop = useIsDesktop();
  if (!festive || !snow || (covered && !desktop)) return null;
  return (
    <div aria-hidden="true" className="snowfall pointer-events-none absolute inset-0 z-[5] overflow-hidden">
      <span className="snow-sway snow-sway-far">
        <span className="snow-layer snow-far" />
      </span>
      <span className="snow-sway snow-sway-mid">
        <span className="snow-layer snow-mid" />
      </span>
      <span className="snow-sway snow-sway-near">
        <span className="snow-layer snow-near" />
      </span>
    </div>
  );
}

export function FestiveBanner() {
  const { t } = useTranslation();
  const on = useFestive();
  const snow = useSettings((state) => state.snow);
  const setSnow = useSettings((state) => state.setSnow);
  if (!on) return null;
  return (
    <div className="festive-card relative mb-2.5 flex items-center gap-3 overflow-hidden rounded-[20px] py-2.5 pr-2 pl-3">
      <span className="festive-sparkle" style={{ left: '38%', top: '22%' }} />
      <span className="festive-sparkle" style={{ left: '61%', top: '68%', animationDelay: '1.1s' }} />
      <span className="festive-sparkle" style={{ left: '79%', top: '30%', animationDelay: '2s' }} />
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-300">
        <TreePine className="size-5" />
      </span>
      <span className="relative min-w-0 flex-1 text-[14px] leading-snug font-semibold">{t('festive.greeting')}</span>
      <button
        type="button"
        aria-pressed={snow}
        onClick={() => setSnow(!snow)}
        className={`press relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${snow ? 'bg-sky-500/20 text-sky-700 dark:text-sky-200' : 'bg-raised text-muted'}`}
      >
        <Snowflake className="size-4" />
        {snow ? t('festive.snowOn') : t('festive.snowOff')}
      </button>
    </div>
  );
}
