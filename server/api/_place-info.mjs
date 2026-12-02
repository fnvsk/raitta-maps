import { randomBytes } from 'node:crypto';
import { allow, originOk } from './_limit.mjs';
import { put } from '@vercel/blob';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim().replace(/^["']|["']$/g, '');
const CHAT_ID = process.env.FEEDBACK_CHAT_ID?.trim() || '6575276233';
const ORIGINS = new Set(['https://raita-xi.vercel.app', 'https://raitta.fi', 'https://www.raitta.fi', 'https://maps.raitta.fi', 'https://localhost', 'capacitor://localhost']);

const PLACE = /^(osm\/(node|way|relation)\/\d{1,20}|wd\/Q\d{1,12}|ovt\/[0-9a-f-]{36})$/;
export const HOURS = /^(?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))? (?:off|(?:[01]\d|2[0-4]):[0-5]\d-(?:[01]\d|2[0-4]):[0-5]\d)(?:; )?)+$/;
const PHONE = /^\+?[\d\s()-]{5,24}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1_500_000;

export const config = { api: { bodyParser: { sizeLimit: '6mb' } } };

const escapeHtml = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const field = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function websiteOf(value) {
  const text = field(value, 300);
  if (!text) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function photoOf(value) {
  const match = PHOTO.exec(typeof value === 'string' ? value : '');
  if (!match) return null;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > MAX_PHOTO_BYTES || bytes.length < 2000) return null;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  const webp = bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!jpeg && !png && !webp) return null;
  return { bytes, type: `image/${match[1]}` };
}

async function telegram(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) console.error('place-info', method, res.status, await res.text());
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

  const place = field(body.place, 60);
  if (!PLACE.test(place)) return res.status(400).json({ error: 'place' });
  const name = field(body.name, 120);
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const hours = field(body.hours, 300);
  const description = field(body.description, 1500);
  const phone = field(body.phone, 30);
  const website = websiteOf(body.website);
  const email = field(body.email, 254);
  const language = field(body.language, 5);
  const owner = body.owner === true;
  if (hours && !HOURS.test(hours)) return res.status(400).json({ error: 'hours' });
  if (phone && !PHONE.test(phone)) return res.status(400).json({ error: 'phone' });
  if (website === null) return res.status(400).json({ error: 'website' });
  if (email && !EMAIL.test(email)) return res.status(400).json({ error: 'email' });
  const photos = (Array.isArray(body.photos) ? body.photos : []).slice(0, MAX_PHOTOS).map(photoOf);
  if (photos.some((photo) => !photo)) return res.status(400).json({ error: 'photo' });
  if (!hours && !description && !phone && !website && !photos.length) return res.status(400).json({ error: 'empty' });

  const blocked = await allow(req, 'place', JSON.stringify([place, hours, description, phone, website, photos.length]));
  if (blocked) return res.status(429).json({ error: blocked });

  const id = randomBytes(9).toString('base64url');
  const photoUrls = [];
  for (const [i, photo] of photos.entries()) {
    const { url } = await put(`place-info/pending/${id}-${i}.${photo.type.split('/')[1]}`, photo.bytes, {
      access: 'public',
      addRandomSuffix: true,
      contentType: photo.type,
      cacheControlMaxAge: 31536000,
    });
    photoUrls.push(url);
  }
  const record = {
    id,
    place,
    name,
    lat: Number.isFinite(lat) ? lat : undefined,
    lon: Number.isFinite(lon) ? lon : undefined,
    hours: hours || undefined,
    description: description || undefined,
    phone: phone || undefined,
    website: website || undefined,
    photos: photoUrls,
    owner,
    at: Date.now(),
  };
  await put(`place-info/pending/${id}.json`, JSON.stringify(record), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  });

  if (photoUrls.length) {
    await telegram('sendMediaGroup', { chat_id: CHAT_ID, media: photoUrls.map((media) => ({ type: 'photo', media })) });
  }
  const link = `https://maps.raitta.fi/place/${place}${Number.isFinite(lat) && Number.isFinite(lon) ? `?${new URLSearchParams({ name, lat: String(lat), lon: String(lon) })}` : ''}`;
  const lines = [
    `<b>📍 Новая информация о месте</b>${language ? ` · ${escapeHtml(language)}` : ''}`,
    `<a href="${escapeHtml(link)}">${escapeHtml(name || place)}</a>`,
    '',
    hours ? `🕒 <code>${escapeHtml(hours)}</code>` : '',
    phone ? `📞 ${escapeHtml(phone)}` : '',
    website ? `🌐 ${escapeHtml(website)}` : '',
    description ? `📝 ${escapeHtml(description)}` : '',
    photoUrls.length ? `🖼 Фото: ${photoUrls.length}` : '',
    '',
    owner ? '🏷 Представитель места' : '',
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
          { text: '✅ Опубликовать', callback_data: `pi:ok:${id}` },
          { text: '❌ Отклонить', callback_data: `pi:no:${id}` },
        ],
      ],
    },
  });
  if (!sent) return res.status(502).json({ error: 'delivery' });
  return res.status(200).json({ ok: true });
}
