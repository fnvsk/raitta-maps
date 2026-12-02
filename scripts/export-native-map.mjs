import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const APP = process.env.RAITTA_DEV ?? 'http://localhost:5173/app/';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'native', 'app', 'src', 'main', 'assets');
const LANGUAGES = ['fi', 'en', 'sv', 'ru', 'et'];
const THEMES = ['light', 'dark'];
const MODES = ['bus', 'tram', 'metro', 'train', 'ferry'];
const CHARGER_STATES = ['free', 'busy', 'down', 'unknown'];
const ROAD_SIGNS = ['roadwork', 'closure', 'accident', 'weather', 'notice', 'traffic', 'hazard'];
const REPORTS = ['camera', 'police', 'accident', 'hazard'];
const CATEGORY_PINS = ['airport', 'station', 'bus_station', 'ferry', 'fuel', 'charging', 'school', 'university', 'kindergarten', 'grocery', 'mall', 'pharmacy', 'health', 'dentist', 'cafe', 'restaurant', 'bar', 'atm', 'parking', 'toilets', 'theatre', 'beach', 'zoo', 'stadium', 'taxi', 'carrental', 'bikes', 'vet', 'bakery', 'hairdresser', 'laundry', 'clothes', 'electronics', 'hardware', 'books', 'flowers', 'optician', 'kiosk', 'camping', 'viewpoint', 'nature', 'embassy', 'cars', 'hotel', 'museum', 'library', 'post', 'gym', 'swimming', 'sauna', 'cinema', 'church', 'park', 'playground', 'police', 'alcohol', 'carwash', 'carrepair'];
const KIND_PINS = ['shop', 'food', 'school', 'university', 'landmark', 'station', 'airport', 'place', 'street', 'address', 'atmin', 'atm'];
const RESULT_PINS = [...CATEGORY_PINS.map((id) => `kind:cat-${id}`), ...KIND_PINS.map((id) => `kind:${id}`)].flatMap((id) => [`result-pin|${id}`, `result-pin|${id}|near`]);
const EXTRA_IMAGES = [
  ...MODES.flatMap((mode) => [`vehicle-pin|${mode}`, `vehicle-glyph|${mode}`, `vehicle-dot|${mode}`, `stop|${mode}`, `stop-mini|${mode}`]),
  'fuel-pin',
  'heart-pin',
  'airport-pin',
  'search-pin',
  ...CHARGER_STATES.map((state) => `charger-pin|${state}`),
  ...ROAD_SIGNS.map((kind) => `road-sign|${kind}`),
  ...REPORTS.map((kind) => `report|${kind}`),
  ...RESULT_PINS,
];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

mkdirSync(join(ASSETS, 'style'), { recursive: true });
mkdirSync(join(ASSETS, 'sprite'), { recursive: true });

for (const theme of process.env.CATALOG_ONLY ? [] : THEMES) {
  for (const language of LANGUAGES) {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await page.evaluateOnNewDocument(
      (settings) => localStorage.setItem('raita-settings', JSON.stringify({ state: settings, version: 2 })),
      { onboarded: true, language, theme, region: 'tampere', noLocation: true, studentSeen: true, festive: false, locationAllowed: false },
    );
    await page.goto(APP, { waitUntil: 'networkidle2', timeout: 90_000 });
    await page.waitForFunction(() => window.__raittaMap?.isStyleLoaded(), { timeout: 90_000 });
    await wait(2500);
    await page.evaluate((ids) => {
      const map = window.__raittaMap;
      for (const id of ids) if (!map.hasImage(id)) window.__raittaIcon(id);
    }, EXTRA_IMAGES);
    await wait(3500);

    const style = await page.evaluate(() => {
      const map = window.__raittaMap;
      const raw = map.getStyle();
      for (const [id, source] of Object.entries(raw.sources)) {
        if (source.type === 'geojson' && id !== 'landmark-models') source.data = { type: 'FeatureCollection', features: [] };
      }
      return raw;
    });
    style.layers = style.layers.filter((layer) => layer.type !== 'custom');
    delete style.sprite;
    style.sprite = `asset://sprite/${theme}`;
    writeFileSync(join(ASSETS, 'style', `${theme}-${language}.json`), JSON.stringify(style));

    if (language === 'en') {
      const sprite = await page.evaluate(() => {
        const map = window.__raittaMap;
        const images = map.style.imageManager.images;
        const entries = Object.entries(images).filter(([id]) => !id.startsWith('vehicle-tag|'));
        const GAP = 2;
        const MAX_WIDTH = 2048;
        let x = 0;
        let y = 0;
        let row = 0;
        const placed = [];
        for (const [id, image] of entries.sort((a, b) => b[1].data.height - a[1].data.height)) {
          const { width, height } = image.data;
          if (x + width > MAX_WIDTH) {
            x = 0;
            y += row + GAP;
            row = 0;
          }
          placed.push({ id, image, x, y });
          x += width + GAP;
          row = Math.max(row, height);
        }
        const canvas = document.createElement('canvas');
        canvas.width = MAX_WIDTH;
        canvas.height = y + row;
        const ctx = canvas.getContext('2d');
        const index = {};
        for (const { id, image, x: left, y: top } of placed) {
          const { width, height, data } = image.data;
          const pixels = new ImageData(new Uint8ClampedArray(data), width, height);
          ctx.putImageData(pixels, left, top);
          const entry = { x: left, y: top, width, height, pixelRatio: image.pixelRatio };
          if (image.sdf) entry.sdf = true;
          if (image.stretchX) entry.stretchX = image.stretchX;
          if (image.stretchY) entry.stretchY = image.stretchY;
          if (image.content) entry.content = image.content;
          index[id] = entry;
        }
        return { index, png: canvas.toDataURL('image/png') };
      });
      const png = Buffer.from(sprite.png.split(',')[1], 'base64');
      for (const suffix of ['', '@2x', '@3x']) {
        writeFileSync(join(ASSETS, 'sprite', `${theme}${suffix}.json`), JSON.stringify(sprite.index));
        writeFileSync(join(ASSETS, 'sprite', `${theme}${suffix}.png`), png);
      }
      console.log(`${theme}: ${Object.keys(sprite.index).length} images, ${png.length} bytes`);
    }
    console.log(`${theme}-${language}: ${style.layers.length} layers`);
    await page.close();
  }
}

const page = await browser.newPage();
await page.goto(APP, { waitUntil: 'networkidle2', timeout: 90_000 });
const catalog = await page.evaluate(async () => {
  const base = location.pathname.startsWith('/app/') ? '/app' : '';
  const style = await import(`${base}/src/map/style.ts`);
  const glyphs = await import(`${base}/src/map/poiGlyphs.ts`);
  const categories = await import(`${base}/src/core/categories.ts`);
  return {
    poi: Object.fromEntries(Object.entries(style.POI_CATEGORIES).map(([id, value]) => [id, { color: value.color, glyph: value.glyph, classes: value.classes }])),
    glyphs: glyphs.POI_GLYPH_PATHS,
    categories: categories.CATEGORIES,
  };
});
writeFileSync(join(ASSETS, 'catalog.json'), JSON.stringify(catalog));
console.log(`catalog: ${Object.keys(catalog.poi).length} poi groups, ${catalog.categories.length} categories`);

await browser.close();
