import { randomBytes } from 'node:crypto';
import { allow, originOk } from './_limit.mjs';
import { put } from '@vercel/blob';
import { cityKey } from './_student-sources.mjs';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim().replace(/^["']|["']$/g, '');
const CHAT_ID = process.env.FEEDBACK_CHAT_ID?.trim() || '6575276233';
const ORIGINS = new Set(['https://raita-xi.vercel.app', 'https://raitta.fi', 'https://www.raitta.fi', 'https://maps.raitta.fi', 'https://localhost', 'capacitor://localhost']);
const INSTITUTION = /^[a-z]{2,12}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const MAX_AHEAD_MS = 400 * 24 * 3600 * 1000;

const escapeHtml = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const field = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');


function linkOf(value) {
  const text = field(value, 400);
  if (!text) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

async function telegram(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) console.error('student-event', method, res.status, await res.text());
  return res.ok;
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (!originOk(req, ORIGINS)) return res.status(403).end();
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (!TOKEN || !CHAT_ID) return res.status(503).json({ error: 'not configured' });

  const body = req.body ?? {};
  if (field(body.company, 200)) return res.status(200).json({ ok: true });
  const title = field(body.title, 140);
  const city = field(body.city, 60);
  const place = field(body.place, 160);
  const institution = field(body.institution, 12);
  const description = field(body.description, 1500);
  const email = field(body.email, 254);
  const language = field(body.language, 5);
  const url = linkOf(body.url);
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const languages = (Array.isArray(body.languages) ? body.languages : []).filter((code) => ['fi', 'en', 'sv', 'ru', 'et'].includes(code)).slice(0, 5);
  const located = Number.isFinite(lat) && Number.isFinite(lon) && lat > 59 && lat < 71 && lon > 19 && lon < 32;
  const start = Date.parse(field(body.start, 40));
  const end = body.end ? Date.parse(field(body.end, 40)) : NaN;
  const now = Date.now();
  if (title.length < 3) return res.status(400).json({ error: 'title' });
  if (!city || !cityKey(city)) return res.status(400).json({ error: 'city' });
  if (institution && !INSTITUTION.test(institution)) return res.status(400).json({ error: 'institution' });
  if (!Number.isFinite(start) || start < now - 3600 * 1000 || start > now + MAX_AHEAD_MS) return res.status(400).json({ error: 'start' });
  if (body.end && (!Number.isFinite(end) || end < start)) return res.status(400).json({ error: 'end' });
  if (url === null) return res.status(400).json({ error: 'url' });
  if (email && !EMAIL.test(email)) return res.status(400).json({ error: 'email' });

  const blocked = await allow(req, 'event', JSON.stringify([title.toLowerCase(), city.toLowerCase(), new Date(start).toISOString().slice(0, 16)]));
  if (blocked) return res.status(429).json({ error: blocked });

  const id = randomBytes(9).toString('base64url');
  const record = {
    id,
    title,
    city,
    place: place || undefined,
    languages: languages.length ? languages : undefined,
    lat: located ? Math.round(lat * 1e6) / 1e6 : undefined,
    lon: located ? Math.round(lon * 1e6) / 1e6 : undefined,
    institution: institution || undefined,
    description: description || undefined,
    url: url || undefined,
    start: new Date(start).toISOString(),
    end: Number.isFinite(end) ? new Date(end).toISOString() : undefined,
    at: now,
  };
  await put(`student-events/pending/${id}.json`, JSON.stringify(record), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });
  const when = new Intl.DateTimeFormat('fi-FI', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Helsinki' }).format(start);
  const lines = [
    `<b>🎓 Новое студенческое событие</b>${language ? ` · ${escapeHtml(language)}` : ''}`,
    `<b>${escapeHtml(title)}</b>`,
    `🗓 ${escapeHtml(when)}${Number.isFinite(end) ? ` – ${escapeHtml(new Intl.DateTimeFormat('fi-FI', { timeStyle: 'short', timeZone: 'Europe/Helsinki' }).format(end))}` : ''}`,
    `📍 ${escapeHtml([place, city].filter(Boolean).join(', '))}${located ? ` · <a href="${escapeHtml(`https://maps.raitta.fi/place/pt/${lat.toFixed(5)},${lon.toFixed(5)}?${new URLSearchParams({ name: place || title, lat: lat.toFixed(6), lon: lon.toFixed(6) })}`)}">на карте RAITTA</a>` : ''}`,
    institution ? `🏫 ${escapeHtml(institution.toUpperCase())}` : '',
    languages.length ? `🗣 ${languages.map((code) => code.toUpperCase()).join(' · ')}` : '',
    url ? `🔗 ${escapeHtml(url)}` : '',
    description ? `📝 ${escapeHtml(description)}` : '',
    '',
    email ? `📧 ${escapeHtml(email)}` : '📧 —',
  ].filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''));
  const sent = await telegram('sendMessage', {
    chat_id: CHAT_ID,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [
        [
          { text: '✅ Опубликовать', callback_data: `se:ok:${id}` },
          { text: '❌ Отклонить', callback_data: `se:no:${id}` },
        ],
      ],
    },
  });
  if (!sent) return res.status(502).json({ error: 'delivery' });
  return res.status(200).json({ ok: true });
}
