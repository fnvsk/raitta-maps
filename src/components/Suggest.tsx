import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { foldWord } from '@/core/categories';
import { POI_CATEGORIES, categoryOfClass, poiGlyphOf } from '@/map/style';
import { POI_GLYPH_PATHS, type PoiGlyph } from '@/map/poiGlyphs';

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

const LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'j', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'ju', я: 'ja',
};

const latinOf = (text: string) => text.replace(/[а-я]/g, (letter) => LATIN[letter] ?? letter);

function matches(word: string, tokens: string[]) {
  const folded = foldWord(word);
  return tokens.some((token) => folded.startsWith(token) || (token.length > 2 && token.startsWith(folded) && folded.length > 2));
}

export function Highlight({ text, query }: { text: string; query: string }) {
  const typed = foldWord(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tokens = [...new Set([...typed, ...typed.map(latinOf)])];
  if (!tokens.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let last = 0;
  let any = false;
  for (const found of text.matchAll(WORD)) {
    const start = found.index ?? 0;
    if (!matches(found[0], tokens)) continue;
    any = true;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <b key={start} className="font-bold">
        {found[0]}
      </b>,
    );
    last = start + found[0].length;
  }
  if (!any) {
    const first = text.match(WORD)?.[0];
    if (!first) return <>{text}</>;
    const at = text.indexOf(first);
    return (
      <>
        {text.slice(0, at)}
        <b className="font-bold">{first}</b>
        {text.slice(at + first.length)}
      </>
    );
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

export function useDistanceText() {
  const { t, i18n } = useTranslation();
  return (meters: number) => {
    if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} ${t('search.m')}`;
    const value = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: meters < 10_000 ? 1 : 0 }).format(meters / 1000);
    return `${value} ${t('search.km')}`;
  };
}

export function GlyphIcon({ glyph, className }: { glyph: PoiGlyph; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={POI_GLYPH_PATHS[glyph]} />
    </svg>
  );
}

export function poiOfClass(cls?: string) {
  if (!cls) return null;
  const value = cls.split(':')[1] ?? cls;
  const category = categoryOfClass(value);
  if (!category) return null;
  return { category, color: POI_CATEGORIES[category].color, glyph: poiGlyphOf(value) ?? POI_CATEGORIES[category].glyph };
}

export const suggestTile = 'grid size-9 shrink-0 place-items-center rounded-full';

export function SuggestRow({
  tile,
  title,
  query,
  detail,
  meters,
  onClick,
}: {
  tile: ReactNode;
  title: string;
  query?: string;
  detail?: ReactNode;
  meters?: number | null;
  onClick: () => void;
}) {
  const distance = useDistanceText();
  return (
    <button type="button" onClick={onClick} className="press flex w-full items-start gap-3.5 rounded-[14px] px-2 py-2.5 text-left active:bg-primary-soft">
      <span className="pt-0.5">{tile}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate text-[16px] leading-snug font-normal">{query ? <Highlight text={title} query={query} /> : title}</span>
          {meters != null && meters > 0 && <span className="tabular shrink-0 text-[13.5px] text-muted">{distance(meters)}</span>}
        </span>
        {detail && <span className="mt-0.5 line-clamp-2 block text-[13.5px] leading-snug text-muted">{detail}</span>}
      </span>
    </button>
  );
}
