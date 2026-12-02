import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';

const EDGE = process.env.RAITTA_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const APP = process.env.RAITTA_DEV ?? 'http://localhost:5173/app/';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'landing', 'screens', 'schemes');
const WIDTH = 720;
const HEIGHT = 450;

const SCHEMES = [
  { file: 'helsinki-metro', region: 'helsinki', mode: 'metro', focus: ['Rautatientori', 'Hakaniemi'], span: 600, lift: 20 },
  { file: 'helsinki-tram', region: 'helsinki', mode: 'tram', focus: ['Ylioppilastalo'], span: 680 },
  { file: 'helsinki-rail', region: 'helsinki', mode: 'train', focus: ['Huopalahti', 'Pasila'], span: 760, lift: -60 },
  { file: 'tampere-tram', region: 'tampere', mode: 'tram', focus: ['Koskipuisto', 'Keskustori'], span: 680 },
];

const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--hide-scrollbars'] });
mkdirSync(OUT, { recursive: true });
const meta = {};

for (const scheme of SCHEMES) {
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 2 });
  await page.goto(APP, { waitUntil: 'networkidle0', timeout: 90_000 });
  const lines = await page.evaluate(
    async ({ scheme, width, height }) => {
      const base = location.pathname.startsWith('/app/') ? '/app' : '';
      const app = new URL('.', location.href).pathname;
      const { buildNetwork } = await import(`${base}/src/core/scheme.ts`);
      const draw = await import(`${base}/src/core/schemeDraw.ts`);
      const hand = await import(`${base}/src/core/schemeHand.ts`);
      const load = async (path) => {
        const res = await fetch(`${app}data/${path}`);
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
      const layout = hand.schemeFor(network);
      const pictures = hand.picturesFor(network, Object.values(landmarks).flat(), 'en');
      const signs = {};
      for (const station of network.stations) {
        const picture = pictures[station.id];
        const kinds = layout.kinds[station.id];
        if (!kinds && !picture) continue;
        signs[station.id] = { kinds, picture: picture ? { url: `${app}data/sights/${String(picture.pic).padStart(2, '0')}.png`, title: picture.title } : undefined };
      }
      await Promise.all([document.fonts.load(`500 ${draw.FONT}px "Inter Variable"`), document.fonts.load(`700 ${draw.FONT}px "Inter Variable"`)]);
      const context = document.createElement('canvas').getContext('2d');
      const measure = (text, bold) => {
        context.font = `${bold ? 700 : 500} ${draw.FONT}px "Inter Variable", system-ui, sans-serif`;
        return context.measureText(text).width - text.length * 0.1;
      };
      const drawn = draw.drawScheme(network, layout.pos, { sides: layout.sides, signs, measure });

      const ink = '#171C27';
      const paper = '#F6F7F9';
      const water = '#DBEAF8';
      const font = '"Inter Variable", system-ui, sans-serif';
      const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const parts = [];
      parts.push(`<g fill="${water}" stroke="${water}" stroke-linejoin="round" stroke-linecap="round">`);
      for (const area of layout.water.areas) parts.push(`<path d="${draw.smoothOutline(area, true)}" stroke-width="8"/>`);
      for (const river of layout.water.rivers) parts.push(`<path d="${draw.smoothOutline(river.path, false)}" fill="none" stroke-width="${river.width}"/>`);
      parts.push('</g>');
      for (const line of drawn.lines) for (const d of line.paths) parts.push(`<path d="${d}" fill="none" stroke="${line.color}" stroke-width="${draw.LINE_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>`);
      for (const station of drawn.stations) {
        const [a, b] = draw.stationSpan(station);
        if (station.change) {
          parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${ink}" stroke-width="${draw.LINE_WIDTH + draw.CHANGE_RIM * 2 + 3}" stroke-linecap="round"/>`);
          parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#FFFFFF" stroke-width="${draw.LINE_WIDTH + 3}" stroke-linecap="round"/>`);
        } else if (station.shared) parts.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#FFFFFF" stroke-width="${draw.STOP_R * 2}" stroke-linecap="round"/>`);
        else parts.push(`<circle cx="${a[0]}" cy="${a[1]}" r="${draw.STOP_R}" fill="#FFFFFF"/>`);
      }
      for (const badge of drawn.badges) {
        parts.push(`<rect x="${badge.x - badge.width / 2}" y="${badge.y - draw.BADGE_H / 2}" width="${badge.width}" height="${draw.BADGE_H}" rx="6" fill="${badge.color}"/>`);
        parts.push(`<text x="${badge.x}" y="${badge.y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#FFFFFF" font-family='${font}'>${esc(badge.line)}</text>`);
      }
      drawn.labels.forEach((label, index) => {
        parts.push(
          `<text x="${label.x}" y="${label.y}" text-anchor="${label.anchor}" font-size="${draw.FONT}" letter-spacing="-0.1" font-weight="${label.bold ? 700 : 500}" fill="${ink}" stroke="${paper}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke" font-family='${font}'>${esc(label.text)}</text>`,
        );
        label.signs.forEach((sign, i) => {
          const x = sign.x - sign.size / 2;
          const y = sign.y - sign.size / 2;
          if (sign.kind) {
            const kind = draw.SIGNS[sign.kind];
            parts.push(`<rect x="${x}" y="${y}" width="${sign.size}" height="${sign.size}" rx="4" fill="${kind.color}"/>`);
            parts.push(`<path d="${kind.path}" fill="#FFFFFF" fill-rule="evenodd" transform="translate(${sign.x - 4.8} ${sign.y - 4.8}) scale(0.8)"/>`);
          } else if (sign.picture) {
            const id = `pic-${index}-${i}`;
            parts.push(`<mask id="${id}" maskContentUnits="userSpaceOnUse"><image href="${sign.picture}" x="${x}" y="${y}" width="${sign.size}" height="${sign.size}"/></mask>`);
            parts.push(`<rect x="${x}" y="${y}" width="${sign.size}" height="${sign.size}" fill="${ink}" opacity="0.82" mask="url(#${id})"/>`);
          }
        });
      });

      const focus = drawn.stations.filter((station) => scheme.focus.includes(station.name));
      const [x0, y0, x1, y1] = drawn.bounds;
      const centre = focus.length
        ? [focus.reduce((sum, station) => sum + station.centre[0], 0) / focus.length, focus.reduce((sum, station) => sum + station.centre[1], 0) / focus.length + (scheme.lift ?? 0)]
        : [(x0 + x1) / 2, (y0 + y1) / 2];
      const span = scheme.span;
      const tall = (span * height) / width;
      const view = [centre[0] - span / 2, centre[1] - tall / 2, span, tall];
      const urls = [...new Set(drawn.labels.flatMap((label) => label.signs.map((sign) => sign.picture).filter(Boolean)))];
      await Promise.all(urls.map((url) => new Promise((resolve) => Object.assign(new Image(), { onload: resolve, onerror: resolve, src: url }))));

      document.body.innerHTML = `<div id="shot" style="position:fixed;inset:0;background:${paper}"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view.join(' ')}">${parts.join('')}</svg></div>`;
      await new Promise((resolve) => setTimeout(resolve, 600));
      const name = (id) => lines.find((line) => line.id === id)?.id ?? id;
      return network.lines.map((id) => ({ name: name(id), color: network.colors[id] }));
    },
    { scheme, width: WIDTH, height: HEIGHT },
  );
  const png = await (await page.$('#shot')).screenshot({ type: 'png' });
  await sharp(png).webp({ quality: 86 }).toFile(join(OUT, `${scheme.file}.webp`));
  meta[scheme.file] = { lines };
  console.log(scheme.file, lines.length, 'lines');
  await page.close();
}

writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta) + '\n');
await browser.close();
