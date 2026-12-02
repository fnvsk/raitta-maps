import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'native', 'app', 'src', 'main', 'assets', 'i18n');
mkdirSync(OUT, { recursive: true });

for (const code of ['fi', 'en', 'sv', 'ru', 'et']) {
  const strings = (await import(`../src/i18n/locales/${code}.ts`))[code];
  writeFileSync(join(OUT, `${code}.json`), JSON.stringify(strings));
  console.log(code, Object.keys(strings).length);
}
