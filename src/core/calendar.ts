export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end?: string;
  place?: string;
  description?: string;
  url?: string;
}

const DEFAULT_LENGTH_MS = 2 * 3600 * 1000;
const REMIND_BEFORE = '-PT1H';

const stamp = (time: number) => new Date(time).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const escapeText = (text: string) => text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);

function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

export function eventEnd(event: CalendarEvent) {
  const start = Date.parse(event.start);
  const end = event.end ? Date.parse(event.end) : NaN;
  return Number.isFinite(end) && end > start ? end : start + DEFAULT_LENGTH_MS;
}

export function icsOf(event: CalendarEvent, reminder: string) {
  const start = Date.parse(event.start);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RAITTA//Student events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id.replace(/[^\w.-]/g, '')}@raitta.fi`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(eventEnd(event))}`,
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.place ? [`LOCATION:${escapeText(event.place)}`] : []),
    ...(event.description || event.url ? [`DESCRIPTION:${escapeText([event.description, event.url].filter(Boolean).join('\n\n'))}`] : []),
    ...(event.url ? [`URL:${event.url}`] : []),
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(reminder)}`,
    `TRIGGER:${REMIND_BEFORE}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n');
}

export function downloadIcs(event: CalendarEvent, reminder: string) {
  const blob = new Blob([icsOf(event, reminder)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${event.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'event'}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function googleCalendarUrl(event: CalendarEvent) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${stamp(Date.parse(event.start))}/${stamp(eventEnd(event))}`,
    details: [event.description, event.url].filter(Boolean).join('\n\n'),
    location: event.place ?? '',
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
