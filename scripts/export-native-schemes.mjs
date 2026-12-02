import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const EDGE = process.env.RAITTA_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const APP = process.env.RAITTA_DEV ?? 'http://localhost:5173/app/';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'native', 'app', 'src', 'main', 'assets', 'schemes');
const LANGUAGES = ['fi', 'en', 'sv', 'ru', 'et'];
const SCHEMES = [
  { region: 'helsinki', kind: 'metro', mode: 'metro' },
  { region: 'helsinki', kind: 'tram', mode: 'tram' },
  { region: 'helsinki', kind: 'rail', mode: 'train' },
  { region: 'tampere', kind: 'tram', mode: 'tram' },
];

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true });
mkdirSync(join(OUT, 'sights'), { recursive: true });
const pictures = new Set();
const index = [];

for (const scheme of SCHEMES) {
  const page = await browser.newPage();
  await page.goto(APP, { waitUntil: 'networkidle2', timeout: 90_000 });
  const result = await page.evaluate(
    async ({ scheme, languages }) => {
      const base = location.pathname.startsWith('/app/') ? '/app' : '';
      const { buildNetwork } = await import(`${base}/src/core/scheme.ts`);
      const draw = await import(`${base}/src/core/schemeDraw.ts`);
      const hand = await import(`${base}/src/core/schemeHand.ts`);
      const load = async (path) => {
        const res = await fetch(`${base}/data/${path}`);
        if (!path.endsWith('.gz') || res.headers.get('content-encoding')) return res.json();
        return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
      };
      const [lines, patterns, stops, landmarks] = await Promise.all([
        load(`${scheme.region}/lines.json.gz`),
        load(`${scheme.region}/patterns.json.gz`),
        load(`${scheme.region}/stops.json.gz`),
        load('landmarks.json').catch(() => ({})),
      ]);
      const network = buildNetwork(scheme.mode, lines, patterns, stops);
      if (!network.stations.length) return null;
      const layout = hand.schemeFor(network);
      const all = Object.values(landmarks).flat();
      const byLanguage = Object.fromEntries(languages.map((language) => [language, hand.picturesFor(network, all, language)]));
      const signs = {};
      for (const station of network.stations) {
        const picture = byLanguage.en[station.id];
        const kinds = layout.kinds[station.id];
        if (!kinds && !picture) continue;
        signs[station.id] = { kinds, picture: picture ? { url: `pic:${picture.pic}`, title: picture.title } : undefined };
      }
      await Promise.all([document.fonts.load(`500 ${draw.FONT}px "Inter Variable"`), document.fonts.load(`700 ${draw.FONT}px "Inter Variable"`)]);
      const context = document.createElement('canvas').getContext('2d');
      const measure = (text, bold) => {
        context.font = `${bold ? 700 : 500} ${draw.FONT}px "Inter Variable", system-ui, sans-serif`;
        return context.measureText(text).width - text.length * 0.1;
      };
      const drawn = draw.drawScheme(network, layout.pos, { sides: layout.sides, signs, measure });
      const round = (n) => Math.round(n * 100) / 100;
      const point = (p) => [round(p[0]), round(p[1])];
      return {
        region: scheme.region,
        kind: scheme.kind,
        mode: scheme.mode,
        lines: network.lines,
        colors: network.colors,
        runs: network.runs,
        stations: network.stations.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, stops: s.stops, lines: s.lines })),
        edges: network.edges,
        pos: Object.fromEntries(Object.entries(layout.pos).map(([id, p]) => [id, point(p)])),
        water: {
          areas: layout.water.areas.map((area) => draw.smoothOutline(area, true)),
          rivers: layout.water.rivers.map((river) => ({ d: draw.smoothOutline(river.path, false), width: river.width })),
        },
        drawn: {
          lines: drawn.lines,
          stations: drawn.stations.map((s) => {
            const [a, b] = draw.stationSpan(s);
            return { id: s.id, a: point(a), b: point(b), centre: point(s.centre), change: s.change, shared: s.shared };
          }),
          labels: drawn.labels.map((l) => ({
            id: l.id,
            text: l.text,
            x: round(l.x),
            y: round(l.y),
            anchor: l.anchor,
            bold: l.bold,
            signs: l.signs.map((sign) => ({
              kind: sign.kind,
              pic: sign.picture ? Number(sign.picture.slice(4)) : undefined,
              x: round(sign.x),
              y: round(sign.y),
              size: sign.size,
              wikidata: sign.picture ? byLanguage.en[l.id]?.wikidata : undefined,
              titles: sign.picture ? Object.fromEntries(languages.map((language) => [language, byLanguage[language][l.id]?.title])) : undefined,
            })),
          })),
          badges: drawn.badges,
          bounds: drawn.bounds,
        },
        signs: draw.SIGNS,
        constants: { line: draw.LINE_WIDTH, stop: draw.STOP_R, rim: draw.CHANGE_RIM, font: draw.FONT, badge: draw.BADGE_H },
      };
    },
    { scheme, languages: LANGUAGES },
  );
  await page.close();
  if (!result) continue;
  for (const label of result.drawn.labels) for (const sign of label.signs) if (sign.pic) pictures.add(sign.pic);
  const file = `${scheme.region}-${scheme.kind}.json`;
  writeFileSync(join(OUT, file), JSON.stringify(result));
  index.push({ region: scheme.region, kind: scheme.kind, file });
  console.log(file, result.stations.length, 'stations');
}

for (const pic of pictures) {
  const name = `${String(pic).padStart(2, '0')}.png`;
  const source = join(ROOT, 'public', 'data', 'sights', name);
  if (existsSync(source)) copyFileSync(source, join(OUT, 'sights', name));
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
await browser.close();
console.log(`${pictures.size} pictures`);
