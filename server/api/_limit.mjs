import { createHash } from 'node:crypto';
import { head, put } from '@vercel/blob';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const SALT = process.env.LIMIT_SALT?.trim() || 'raitta-limits';

const digest = (text) => createHash('sha256').update(`${text}|${SALT}`).digest('hex').slice(0, 32);

async function read(path) {
  try {
    const { url } = await head(path);
    const res = await fetch(`${url}?fresh=${Date.now()}`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const save = (path, value) =>
  put(path, JSON.stringify(value), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 0 });

export function clientOf(req) {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  return forwarded || String(req.headers['x-real-ip'] ?? '') || req.socket?.remoteAddress || 'unknown';
}

export async function allow(req, kind, content, { perHour = 3, perDay = 10, total = 40 } = {}) {
  const now = Date.now();
  const who = digest(clientOf(req));
  const sameContent = `limits/${kind}/seen/${digest(content)}.json`;
  const seen = await read(sameContent);
  if (seen && now - seen.at < DAY) return 'duplicate';
  const mine = ((await read(`limits/${kind}/${who}.json`)) ?? []).filter((at) => now - at < DAY);
  if (mine.filter((at) => now - at < HOUR).length >= perHour || mine.length >= perDay) return 'rate';
  const all = ((await read(`limits/${kind}/_all.json`)) ?? []).filter((at) => now - at < HOUR);
  if (all.length >= total) return 'rate';
  await Promise.all([save(`limits/${kind}/${who}.json`, [...mine, now]), save(`limits/${kind}/_all.json`, [...all, now]), save(sameContent, { at: now })]);
  return null;
}

export function originOk(req, origins) {
  const origin = req.headers.origin;
  if (origin) return origins.has(origin);
  return /^raitta-android\/\d/.test(String(req.headers['x-raitta-client'] ?? ''));
}
