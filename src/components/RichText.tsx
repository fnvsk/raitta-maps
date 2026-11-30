import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const LINK = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;
const COLLAPSED_CHARS = 260;

function linked(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const at = match.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    const value = match[0];
    const email = !value.startsWith('http');
    parts.push(
      <a
        key={at}
        href={email ? `mailto:${value}` : value}
        target={email ? undefined : '_blank'}
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="font-medium break-all text-primary"
      >
        {email ? value : value.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
      </a>,
    );
    last = at + value.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function RichText({ text, className = '' }: { text: string; className?: string }) {
  const { t } = useTranslation();
  const long = text.length > COLLAPSED_CHARS;
  const [open, setOpen] = useState(false);
  const shown = long && !open ? `${text.slice(0, COLLAPSED_CHARS).replace(/\s+\S*$/, '')}…` : text;
  const paragraphs = shown.split(/\n{2,}/).map((block) => block.split('\n'));
  return (
    <div className={className}>
      {paragraphs.map((lines, i) => (
        <p key={i} className={i ? 'mt-2' : undefined}>
          {lines.map((line, j) => (
            <span key={j}>
              {j > 0 && <br />}
              {linked(line)}
            </span>
          ))}
        </p>
      ))}
      {long && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
          }}
          className="press mt-1.5 text-[13.5px] font-semibold text-primary"
        >
          {open ? t('student.less') : t('student.more')}
        </button>
      )}
    </div>
  );
}
