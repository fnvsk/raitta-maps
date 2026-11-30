const UA = 'RAITTA/1.0 (https://raitta.fi)';
const BLOB = 'https://f1yoxxxx0uttckpp.public.blob.vercel-storage.com/student-events/live';
const KIDE = 'https://api.kide.app/api';
const KIDE_PAGE = 50;
const KIDE_CATEGORIES = [
  'Students events',
  'Leisure events',
  'Appros',
  'For exchange students',
  'For freshmen',
  'Cruises',
  'Sitz',
  'Annual balls',
  'E-sports',
  'Movies',
  'Excursions and seminars',
  'Festivals',
  'Hobbies',
  'Gigs and concerts',
  'Courses and training',
  'Lifestyle',
  'Exercise and sports',
  'For high school students',
  'Matches and tournaments',
  'Games',
  'Interdisciplinary',
  'Food and drinks',
  'Theatre',
  'Nightlife',
  'Events',
  'Online and Livestream',
];
const LONGEST_MS = 3 * 24 * 3600 * 1000;
const AHEAD_MS = 120 * 24 * 3600 * 1000;
const PLACE_REACH_M = 40_000;
const PAGE_LOOKUPS = 20;
const CANCELLED = /(^|[\s([{|:*-])(peruttu|peruutettu|peruuntunut|cancelled|canceled|inställt|inhiberat|avlyst)($|[\s)\]}|:!.,*-])/i;
const STUDENT_WORDS = /opiskelij|student|yliopisto|ammattikorkeakoulu|korkeakoulu|kampus|campus|\bamk\b|ylioppilas|sitsit|appro|wappu|vappu|fuksi/i;
const LINKED_WORDS = ['opiskelija', 'opiskelijat', 'student', 'students', 'yliopisto', 'korkeakoulu', 'kampus'];
const HELSINKI_EVENTS = 'https://api.hel.fi/linkedevents/v1';
const ESPOO_EVENTS = 'https://api.espoo.fi/events/v1';

export const REGIONS = {
  helsinki: {
    cities: ['Helsinki', 'Espoo', 'Vantaa', 'Kauniainen'],
    center: [60.1826, 24.9569],
    feeds: [
      { kind: 'linked', base: HELSINKI_EVENTS, city: 'Helsinki', site: 'tapahtumat.hel.fi' },
      { kind: 'linked', base: ESPOO_EVENTS, city: 'Espoo', site: 'tapahtumat.espoo.fi' },
    ],
  },
  tampere: {
    cities: ['Tampere'],
    center: [61.4973, 23.766],
    feeds: [
      { kind: 'tuni' },
      { kind: 'hubs' },
      { kind: 'ics', url: 'https://calendar.google.com/calendar/ical/tamkparvi%40gmail.com/public/basic.ics', institution: 'tamk', organizer: 'TAMK Parvi', city: 'Tampere', defaultPlace: 'TAMK Pääkampus, Kuntokatu 3, Tampere' },
    ],
  },
  turku: { cities: ['Turku'], center: [60.4571, 22.2691], feeds: [{ kind: 'rss', url: 'https://www.turkuamk.fi/feed/?post_type=event', institution: 'tuas' }] },
  oulu: { cities: ['Oulu'], center: [65.0161, 25.4718], feeds: [] },
  jyvaskyla: { cities: ['Jyväskylä'], center: [62.243, 25.7523], feeds: [] },
  kuopio: { cities: ['Kuopio'], center: [62.8934, 27.6643], feeds: [] },
  lahti: { cities: ['Lahti'], center: [60.9804, 25.6603], feeds: [] },
  pori: { cities: ['Pori'], center: [61.4837, 21.7944], feeds: [] },
  joensuu: { cities: ['Joensuu'], center: [62.6004, 29.7669], feeds: [] },
  lappeenranta: { cities: ['Lappeenranta'], center: [61.06, 28.1946], feeds: [] },
  hameenlinna: { cities: ['Hämeenlinna'], center: [61, 24.4776], feeds: [] },
  vaasa: { cities: ['Vaasa'], center: [63.0933, 21.6146], feeds: [] },
  rovaniemi: { cities: ['Rovaniemi'], center: [66.4998, 25.7315], feeds: [] },
  kotka: { cities: ['Kotka'], center: [60.4677, 26.945], feeds: [] },
  kouvola: { cities: ['Kouvola'], center: [60.8679, 26.6988], feeds: [] },
  mikkeli: { cities: ['Mikkeli'], center: [61.6897, 27.2756], feeds: [] },
  salo: { cities: ['Salo'], center: [60.3874, 23.1214], feeds: [] },
  kajaani: { cities: ['Kajaani'], center: [64.226, 27.728], feeds: [] },
  raasepori: { cities: ['Raasepori'], center: [60.0712, 23.6758], feeds: [] },
};

const INSTITUTION_WORDS = [
  ['metropolia', 'metropolia'],
  ['haaga-helia', 'haagahelia'],
  ['laurea', 'laurea'],
  ['arcada', 'arcada'],
  ['aalto', 'aalto'],
  ['otaniemi', 'aalto'],
  ['helsingin yliopisto', 'helsinki'],
  ['university of helsinki', 'helsinki'],
  ['hanken', 'hanken'],
  ['taideyliopisto', 'uniarts'],
  ['tamk', 'tamk'],
  ['tampereen ammattikorkeakoulu', 'tamk'],
  ['tampereen yliopisto', 'tuni'],
  ['hervannan kampus', 'tuni'],
  ['kaupin kampus', 'tuni'],
  ['turun yliopisto', 'turku'],
  ['åbo akademi', 'abo'],
  ['turun amk', 'tuas'],
  ['oulun yliopisto', 'oulu'],
  ['oamk', 'oamk'],
  ['jyväskylän yliopisto', 'jyu'],
  ['jamk', 'jamk'],
  ['lut', 'lut'],
  ['lab ', 'lab'],
  ['xamk', 'xamk'],
  ['savonia', 'savonia'],
  ['uef', 'uef'],
  ['karelia', 'karelia'],
];

export const cityKey = (city) =>
  city
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const decode = (text) =>
  String(text ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const decodeText = (text) =>
  String(text ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const cleanTitle = (title) =>
  title
    .replace(/^\s*[([]\s*(fi|en|sv|fin|eng|swe|suomi|english)(\s*[/&,+-]\s*(fi|en|sv|fin|eng|swe|suomi|english))*\s*[)\]]\s*/i, '')
    .replace(/^\*+\s*|\s*\*+$/g, '')
    .trim();

const SIGN_UP = /ilmoittau|pre-?registration|registration (is )?(required|needed)|sign[ -]?up (is )?(required|needed)|anmälan krävs|förhandsanmälan|vaatii .{0,20}ilmoittautumisen/i;

const tag = (item, name) => decode(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(item)?.[1]);

export function helsinkiTime(year, month, day, hour = 0, minute = 0) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
      .formatToParts(guess)
      .map((p) => [p.type, Number(p.value)]),
  );
  const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return guess - (shown - guess);
}

const DATE = /(\d{1,2})\.(\d{1,2})\.(\d{4})/;
const TIME = /(\d{1,2})[.:](\d{2})/;

export function tuniDates(text) {
  const match = /(\d{1,2}\.\d{1,2}\.\d{4})\s+(\d{1,2}[.:]\d{2})(?:\s*[–-]\s*(?:(\d{1,2}\.\d{1,2}\.\d{4})\s+)?(\d{1,2}[.:]\d{2}))?\s*$/.exec(text);
  if (!match) return null;
  const [, day, from, endDay, to] = match;
  const [, d, m, y] = DATE.exec(day).map(Number);
  const [, h, min] = TIME.exec(from).map(Number);
  const start = helsinkiTime(y, m, d, h, min);
  let end;
  if (to) {
    const [, ed, em, ey] = endDay ? DATE.exec(endDay).map(Number) : [0, d, m, y];
    const [, eh, emin] = TIME.exec(to).map(Number);
    end = helsinkiTime(ey, em, ed, eh, emin);
  }
  return { start, end, summary: text.slice(0, match.index).trim() };
}

export function looseDates(text) {
  const range = /(\d{1,2})\.?\s*[–-]\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text);
  if (range) {
    const [, from, to, m, y] = range.map(Number);
    return { start: helsinkiTime(y, m, from, 10), end: helsinkiTime(y, m, to, 18) };
  }
  const single = /(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*(?:klo\.?\s*)?(\d{1,2})[.:](\d{2}))?/.exec(text);
  if (!single) return null;
  const [, d, m, y, h, min] = single;
  return { start: helsinkiTime(Number(y), Number(m), Number(d), h ? Number(h) : 10, min ? Number(min) : 0) };
}

export function tuniPlace(html) {
  const match = /visually-hidden">(?:Sijainti|Location)<\/span><span[^>]*>([^<]+)<\/span>(?:<\/div><\/div><div[^>]*><span[^>]*>([^<]+)<\/span>)?/.exec(html);
  if (!match) return null;
  const address = decode(match[1]);
  const venue = match[2] ? decode(match[2]) : '';
  return { address, place: [venue, address].filter(Boolean).join(', ') };
}

async function getText(url, timeout = 8000) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.text();
}

async function getJson(url, timeout = 8000) {
  return JSON.parse(await getText(url, timeout));
}

async function tuniEvents(language) {
  const feed = await getText(`https://www.tuni.fi/${language === 'fi' ? 'fi' : 'en'}/feeds/events`);
  const list = [...feed.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const link = tag(item, 'link');
    const dates = tuniDates(tag(item, 'description'));
    if (!dates) return [];
    return [
      {
        id: `tuni-${tag(item, 'guid') || link}`,
        title: tag(item, 'title'),
        start: new Date(dates.start).toISOString(),
        end: dates.end ? new Date(dates.end).toISOString() : undefined,
        city: 'Tampere',
        institution: /\/tamk\//.test(link) ? 'tamk' : 'tuni',
        description: dates.summary.slice(0, 500) || undefined,
        url: link,
        source: 'university',
      },
    ];
  });
  const upcoming = list.filter((event) => !CANCELLED.test(event.title) && Date.parse(event.end ?? event.start) >= Date.now());
  await Promise.all(
    upcoming.slice(0, PAGE_LOOKUPS).map(async (event) => {
      try {
        const found = tuniPlace(await getText(event.url));
        if (found) Object.assign(event, { place: found.place, address: found.address });
      } catch {
        return;
      }
    }),
  );
  return upcoming;
}

async function rssEvents(url, institution, city) {
  const feed = await getText(url);
  return [...feed.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const description = tag(item, 'description');
    const dates = looseDates(description);
    if (!dates) return [];
    return [
      {
        id: `${institution}-${tag(item, 'guid') || tag(item, 'link')}`,
        title: tag(item, 'title'),
        start: new Date(dates.start).toISOString(),
        end: dates.end ? new Date(dates.end).toISOString() : undefined,
        city,
        institution,
        description: description.slice(0, 500),
        url: tag(item, 'link'),
        source: 'university',
      },
    ];
  });
}

let kideCategories = null;

async function kideCategoryIds() {
  if (!kideCategories) {
    const { model = [] } = await getJson(`${KIDE}/categories`);
    kideCategories = model
      .map((category) => {
        try {
          return { id: category.id, name: JSON.parse(category.name).en };
        } catch {
          return null;
        }
      })
      .filter((category) => category && KIDE_CATEGORIES.includes(category.name))
      .map((category) => category.id);
  }
  return kideCategories;
}

async function kidePage(city, categoryId) {
  const params = new URLSearchParams({ city, productType: '1', pageSize: String(KIDE_PAGE) });
  if (categoryId) params.set('categoryId', categoryId);
  const { model = [] } = await getJson(`${KIDE}/products?${params}`);
  return model;
}

async function kideEvents(city) {
  const first = await kidePage(city);
  const products = new Map(first.map((p) => [p.id, p]));
  if (first.length >= KIDE_PAGE) {
    for (const id of await kideCategoryIds()) {
      try {
        for (const p of await kidePage(city, id)) products.set(p.id, p);
      } catch {
        continue;
      }
    }
  }
  return [...products.values()].flatMap((product) => {
    const start = Date.parse(product.dateActualFrom ?? '');
    const end = Date.parse(product.dateActualUntil ?? '');
    if (!product.name || !Number.isFinite(start)) return [];
    if (product.isLong || (Number.isFinite(end) && end - start > LONGEST_MS)) return [];
    return [
      {
        id: `kide-${product.id}`,
        title: decode(product.name),
        start: new Date(start).toISOString(),
        end: Number.isFinite(end) ? new Date(end).toISOString() : undefined,
        city,
        place: product.place ? decode(product.place) : undefined,
        organizer: product.companyName ? decode(product.companyName) : undefined,
        url: `https://kide.app/events/${product.id}`,
        source: 'kide',
      },
    ];
  });
}

const ICS_AHEAD_MS = 120 * 24 * 3600 * 1000;
const ICS_MAX_REPEATS = 400;
const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function icsTime(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return NaN;
  const [, y, mo, d, h = '0', mi = '0', , utc] = m;
  if (utc) return Date.UTC(+y, +mo - 1, +d, +h, +mi);
  return helsinkiTime(+y, +mo, +d, +h, +mi);
}

const icsText = (value) =>
  decodeText(
    value
      .replace(/\\n/gi, '\n')
      .replace(/\\([,;\\])/g, '$1'),
  );

export function parseIcs(text, now = Date.now()) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') current = { exdates: new Set() };
    else if (line === 'END:VEVENT' && current) {
      events.push(current);
      current = null;
    } else if (current) {
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const [name, ...params] = line.slice(0, colon).split(';');
      const value = line.slice(colon + 1);
      if (name === 'DTSTART') {
        current.start = icsTime(value, params);
        current.allDay = value.trim().length === 8;
      }
      else if (name === 'DTEND') current.end = icsTime(value, params);
      else if (name === 'SUMMARY') current.title = icsText(value);
      else if (name === 'LOCATION') current.place = icsText(value);
      else if (name === 'DESCRIPTION') current.description = value;
      else if (name === 'URL') current.url = value.trim();
      else if (name === 'UID') current.uid = value.trim();
      else if (name === 'STATUS') current.status = value.trim();
      else if (name === 'RRULE') current.rule = Object.fromEntries(value.split(';').map((part) => part.split('=')));
      else if (name === 'EXDATE') for (const day of value.split(',')) current.exdates.add(icsTime(day, params));
      else if (name === 'RECURRENCE-ID') current.recurrence = icsTime(value, params);
    }
  }
  const until = now + ICS_AHEAD_MS;
  const out = [];
  for (const event of events) {
    if (!event.title || !Number.isFinite(event.start) || event.status === 'CANCELLED') continue;
    const length = Number.isFinite(event.end) ? event.end - event.start : 0;
    const rawDescription = event.description ?? '';
    const link = /href=\\?"(https?:[^"\\]+)/.exec(rawDescription)?.[1] ?? /(https?:\/\/[^\s<>"]+)/.exec(rawDescription)?.[1];
    const base = {
      title: event.title,
      place: event.place,
      description: icsText(rawDescription).replace(/([a-zäöå]{2,})([A-ZÄÖÅ][a-zäöå]{2,})/g, '$1 $2').slice(0, 900) || undefined,
      url: event.url || link,
    };
    const push = (start) => {
      if (start + length < now - 3600 * 1000 || start > until || event.exdates.has(start)) return;
      out.push({ ...base, allDay: event.allDay || undefined, uid: `${event.uid ?? event.title}-${start}`, start, end: length ? start + length : undefined });
    };
    const rule = event.rule;
    if (!rule) {
      push(event.start);
      continue;
    }
    const step = Number(rule.INTERVAL ?? 1);
    const ruleEnd = rule.UNTIL ? icsTime(rule.UNTIL, []) : Infinity;
    const count = rule.COUNT ? Number(rule.COUNT) : Infinity;
    const days = rule.BYDAY ? rule.BYDAY.split(',').map((d) => WEEKDAYS[d.slice(-2)]).filter((d) => d !== undefined) : null;
    let made = 0;
    for (let i = 0; i < ICS_MAX_REPEATS && made < count; i++) {
      let starts = [];
      if (rule.FREQ === 'DAILY') starts = [event.start + i * step * 86400_000];
      else if (rule.FREQ === 'WEEKLY') {
        const weekStart = event.start + i * step * 7 * 86400_000;
        const weekday = new Date(weekStart).getUTCDay();
        starts = (days ?? [weekday]).map((d) => weekStart + ((d - weekday + 7) % 7) * 86400_000).sort((a, b) => a - b);
      } else if (rule.FREQ === 'MONTHLY') {
        const date = new Date(event.start);
        starts = [Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + i * step, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes())];
      } else break;
      let past = false;
      for (const start of starts) {
        if (start < event.start) continue;
        if (start > ruleEnd || start > until || made >= count) {
          past = true;
          break;
        }
        made++;
        push(start);
      }
      if (past) break;
    }
  }
  return out;
}

async function icsEvents(feed) {
  const events = parseIcs(await getText(feed.url, 15000));
  return events.map((event) => {
    const online = /^https?:\/\//.test(event.place ?? '') || /teams\.microsoft|zoom\.us/.test(event.place ?? '');
    return {
    id: `ics-${feed.organizer}-${event.uid}`,
    title: event.title,
    start: new Date(event.start).toISOString(),
    end: event.end ? new Date(event.end).toISOString() : undefined,
    city: feed.city,
    place: online ? 'Online' : (event.place ?? feed.defaultPlace),
    online: online || undefined,
    allDay: event.allDay,
    institution: feed.institution,
    organizer: feed.organizer,
    description: event.description,
    url: event.url ?? (online ? event.place : undefined),
    source: 'university',
  };
  });
}

export function hubsDetails(html) {
  const text = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' '));
  const match = /([^|]{2,90}?)\s*\|\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s*\|\s*(\d{1,2})[:.](\d{2})\s*(?:[-–]\s*(\d{1,2})[:.](\d{2}))?/.exec(text);
  if (!match) return null;
  const [, placeText, d, m, y, h, mi, eh, emi] = match;
  const place = placeText.split(/\s{2,}| (?=[A-ZÅÄÖ][^ ]+ [A-ZÅÄÖ])/).pop().trim();
  const start = helsinkiTime(+y, +m, +d, +h, +mi);
  const end = eh ? helsinkiTime(+y, +m, +d, +eh, +emi) : undefined;
  return { place, start, end };
}

async function hubsEvents(language) {
  const params = new URLSearchParams({ per_page: '30', _fields: 'id,title,link,excerpt', lang: language === 'fi' ? 'fi' : 'en' });
  const list = await getJson(`https://hubs.fi/wp-json/wp/v2/event?${params}`);
  const found = await Promise.all(
    list.slice(0, 30).map(async (item) => {
      try {
        const details = hubsDetails(await getText(item.link));
        if (!details || details.start + 3600 * 1000 < Date.now()) return null;
        return {
          id: `hubs-${item.id}`,
          title: decode(item.title?.rendered),
          start: new Date(details.start).toISOString(),
          end: details.end ? new Date(details.end).toISOString() : undefined,
          city: 'Tampere',
          place: details.place,
          organizer: 'HUBS',
          description: decodeText(item.excerpt?.rendered).slice(0, 700) || undefined,
          url: item.link,
          source: 'university',
        };
      } catch {
        return null;
      }
    }),
  );
  return found.filter(Boolean);
}

const pick = (value, language) => (value ? (value[language] ?? value.fi ?? value.en ?? value.sv ?? undefined) : undefined);

async function linkedEvents(feed, language) {
  const found = new Map();
  for (const word of LINKED_WORDS) {
    try {
      const params = new URLSearchParams({ text: word, start: 'today', page_size: '60', include: 'location', sort: 'start_time' });
      const { data = [] } = await getJson(`${feed.base}/event/?${params}`, 10000);
      for (const event of data) found.set(event.id, event);
    } catch {
      continue;
    }
  }
  return [...found.values()].flatMap((event) => {
    const title = pick(event.name, language);
    const start = Date.parse(event.start_time ?? '');
    const end = Date.parse(event.end_time ?? '');
    if (!title || !Number.isFinite(start)) return [];
    if (Number.isFinite(end) && end - start > LONGEST_MS) return [];
    const place = pick(event.location?.name, language);
    const description = decodeText(pick(event.description, language) ?? pick(event.short_description, language) ?? '');
    if (!STUDENT_WORDS.test(`${title} ${description} ${place ?? ''}`)) return [];
    const words = `${title} ${place ?? ''}`.toLowerCase();
    const [lon, lat] = event.location?.position?.coordinates ?? [];
    return [
      {
        id: event.id,
        title,
        start: new Date(start).toISOString(),
        end: Number.isFinite(end) ? new Date(end).toISOString() : undefined,
        city: feed.city,
        place,
        institution: INSTITUTION_WORDS.find(([word]) => words.includes(word))?.[1],
        description: description.slice(0, 900) || undefined,
        url: pick(event.info_url, language) ?? `https://${feed.site}/${language === 'sv' ? 'sv' : language === 'fi' ? 'fi' : 'en'}/events/${event.id}`,
        lat,
        lon,
        languages: (event.in_language ?? []).map((ref) => /language\/([a-z]{2})/.exec(ref['@id'] ?? '')?.[1]).filter((code) => code && ['fi', 'en', 'sv', 'ru', 'et'].includes(code)),
        source: 'city',
      },
    ];
  });
}

async function communityEvents(city) {
  const res = await fetch(`${BLOB}/${cityKey(city)}.json`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return [];
  return ((await res.json()) ?? []).map((event) => ({ ...event, source: 'community' }));
}

const metres = (a, b) => Math.hypot((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 111_320;

async function locate(events, center, search) {
  const names = [...new Set(events.filter((e) => e.lat === undefined && !e.online && (e.address || e.place)).map((e) => e.address || e.place))];
  const found = new Map();
  for (let i = 0; i < names.length; i += 8) {
    await Promise.all(
      names.slice(i, i + 8).map(async (name) => {
        try {
          const params = new URLSearchParams({ q: name, lat: String(center[0]), lon: String(center[1]), limit: '1' });
          const [first] = await getJson(`${search}?${params}`, 5000);
          if (first && metres(center, [first.lat, first.lon]) <= PLACE_REACH_M) found.set(name, first);
        } catch {
          return;
        }
      }),
    );
  }
  for (const event of events) {
    const hit = found.get(event.address || event.place);
    if (hit && event.lat === undefined) Object.assign(event, { lat: hit.lat, lon: hit.lon, placeDetail: hit.detail });
    delete event.address;
  }
  return events;
}

export async function collectRegion(region, language, { search = 'https://route.raitta.fi/search' } = {}) {
  const config = REGIONS[region];
  if (!config) return [];
  const jobs = [
    ...config.cities.map((name) => communityEvents(name)),
    ...config.cities.map((name) => kideEvents(name)),
    ...config.feeds.map((feed) =>
      feed.kind === 'tuni'
        ? tuniEvents(language)
        : feed.kind === 'linked'
          ? linkedEvents(feed, language)
          : feed.kind === 'ics'
            ? icsEvents(feed)
            : feed.kind === 'hubs'
              ? hubsEvents(language)
              : rssEvents(feed.url, feed.institution, config.cities[0]),
    ),
  ];
  const now = Date.now();
  const settled = await Promise.allSettled(jobs);
  const events = settled
    .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    .filter((event) => event.title && !CANCELLED.test(event.title))
    .filter((event) => Date.parse(event.end ?? event.start) >= now - 3600 * 1000 && Date.parse(event.start) <= now + AHEAD_MS)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const seen = new Set();
  const unique = events.filter((event) => {
    const key = `${event.title.toLowerCase().replace(/\W+/g, '')}|${event.start.slice(0, 13)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (const event of unique) {
    if (!event.languages?.length) event.languages = languagesOf(event.title, event.description ?? '');
    if (SIGN_UP.test(`${event.title} ${event.description ?? ''}`)) event.signUp = true;
    event.title = cleanTitle(event.title) || event.title;
    if (event.description) event.description = event.description.replace(/^\*+\s*/, '').slice(0, 900);
  }
  return locate(unique, config.center, search);
}

const LANGUAGE_CODES = { fi: 'fi', fin: 'fi', suomi: 'fi', en: 'en', eng: 'en', english: 'en', sv: 'sv', swe: 'sv', ru: 'ru', et: 'et' };
const FINNISH_WORDS = /\b(ja|ry|tule|mukaan|kanssa)\b|ilta|illat|tapahtum|joulu|sitsi|vuoro|kerho|opiskelij|kevät|syys|kokous|juhla|paja|kahvi|tunti|luento|retki|kilpailu|[äöå]/i;
const ENGLISH_WORDS = /\b(the|and|night|party|with|for|meet|club|evening|games|students|welcome|join|event|workshop|talk|day)\b/i;

export function languagesOf(title, description = '') {
  const found = new Set();
  for (const group of title.matchAll(/[([]([a-z\s/&,+-]{2,24})[)\]]/gi)) {
    for (const part of group[1].toLowerCase().split(/[\s/&,+-]+/)) if (LANGUAGE_CODES[part]) found.add(LANGUAGE_CODES[part]);
  }
  const text = `${title} ${description}`.toLowerCase();
  if (/in english|englanniksi|på engelska/.test(text)) found.add('en');
  if (/suomeksi|in finnish/.test(text)) found.add('fi');
  if (/på svenska|ruotsiksi/.test(text)) found.add('sv');
  if (found.size) return [...found];
  const finnish = FINNISH_WORDS.test(title);
  const english = ENGLISH_WORDS.test(title);
  if (finnish && english) return ['fi', 'en'];
  if (finnish) return ['fi'];
  if (english) return ['en'];
  return [];
}
