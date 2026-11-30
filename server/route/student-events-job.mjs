import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectRegion, REGIONS } from './_student-sources.mjs';

const OUT = process.env.EVENTS_DIR ?? '/var/www/raitta-route/events';
const SEARCH = process.env.SEARCH_URL ?? 'http://127.0.0.1:8003/search';
const LANGUAGES = ['fi', 'en'];

mkdirSync(OUT, { recursive: true });
const started = Date.now();
let total = 0;
for (const region of Object.keys(REGIONS)) {
  for (const language of LANGUAGES) {
    try {
      const events = await collectRegion(region, language, { search: SEARCH });
      const file = join(OUT, `${region}.${language}.json`);
      writeFileSync(`${file}.tmp`, JSON.stringify(events));
      renameSync(`${file}.tmp`, file);
      if (language === 'fi') total += events.length;
    } catch (error) {
      console.error(region, language, error.message);
    }
  }
}
console.log(`student events: ${total} in ${Object.keys(REGIONS).length} regions, ${Math.round((Date.now() - started) / 1000)} s`);
