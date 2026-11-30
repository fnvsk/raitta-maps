import { Snowflake, TreePine } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings } from '@/state/settings';

const FLAKES = 46;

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
  const on = festive && snow;
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!on || !node || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    const resize = () => {
      width = node.clientWidth;
      height = node.clientHeight;
      node.width = width * ratio;
      node.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const flakes = Array.from({ length: FLAKES }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 2.2,
      speed: 0.25 + Math.random() * 0.6,
      drift: Math.random() * Math.PI * 2,
    }));
    let frame = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(48, now - last) / 16;
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        flake.y += flake.speed * dt;
        flake.drift += 0.012 * dt;
        flake.x += Math.sin(flake.drift) * 0.35 * dt;
        if (flake.y > height + 4) {
          flake.y = -4;
          flake.x = Math.random() * width;
        }
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + flake.r / 6})`;
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    const start = () => {
      if (!frame && !document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const visibility = () => (document.hidden ? stop() : start());
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [on]);
  if (!on) return null;
  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] h-full w-full" />;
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
