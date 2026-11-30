import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, '.cache', 'search', 'campuses.jsonl');
const OUT = join(ROOT, 'public', 'data', 'campuses.json');
const SAME_CAMPUS_M = 350;

const INSTITUTIONS = [
  { id: 'tuni', name: 'Tampereen yliopisto', short: 'TUNI', type: 'university', site: 'https://www.tuni.fi', match: ['tampereen yliopisto', 'tampere university', 'tty ', 'tampereen teknillinen'] },
  { id: 'tamk', name: 'Tampereen ammattikorkeakoulu', short: 'TAMK', type: 'amk', site: 'https://www.tuni.fi/tamk', match: ['tampereen ammattikorkeakoulu', 'tamk', 'tampere university of applied sciences'] },
  { id: 'helsinki', name: 'Helsingin yliopisto', short: 'HY', type: 'university', site: 'https://www.helsinki.fi', match: ['helsingin yliopisto', 'university of helsinki', 'helsingfors universitet'] },
  { id: 'aalto', name: 'Aalto-yliopisto', short: 'Aalto', type: 'university', site: 'https://www.aalto.fi', match: ['aalto-yliopisto', 'aalto university', 'aalto yliopisto', 'aalto-universitetet'] },
  { id: 'turku', name: 'Turun yliopisto', short: 'UTU', type: 'university', site: 'https://www.utu.fi', match: ['turun yliopisto', 'university of turku'] },
  { id: 'abo', name: 'Åbo Akademi', short: 'ÅA', type: 'university', site: 'https://www.abo.fi', match: ['åbo akademi', 'abo akademi'] },
  { id: 'oulu', name: 'Oulun yliopisto', short: 'OY', type: 'university', site: 'https://www.oulu.fi', match: ['oulun yliopisto', 'university of oulu'] },
  { id: 'jyu', name: 'Jyväskylän yliopisto', short: 'JYU', type: 'university', site: 'https://www.jyu.fi', match: ['jyväskylän yliopisto', 'university of jyväskylä'] },
  { id: 'uef', name: 'Itä-Suomen yliopisto', short: 'UEF', type: 'university', site: 'https://www.uef.fi', match: ['itä-suomen yliopisto', 'university of eastern finland'] },
  { id: 'lut', name: 'LUT-yliopisto', short: 'LUT', type: 'university', site: 'https://www.lut.fi', match: ['lut-yliopisto', 'lut university', 'lappeenrannan teknillinen', 'lut yliopisto'] },
  { id: 'uwasa', name: 'Vaasan yliopisto', short: 'UVA', type: 'university', site: 'https://www.uwasa.fi', match: ['vaasan yliopisto', 'university of vaasa'] },
  { id: 'ulapland', name: 'Lapin yliopisto', short: 'ULAP', type: 'university', site: 'https://www.ulapland.fi', match: ['lapin yliopisto', 'university of lapland'] },
  { id: 'uniarts', name: 'Taideyliopisto', short: 'Uniarts', type: 'university', site: 'https://www.uniarts.fi', match: ['taideyliopisto', 'uniarts', 'sibelius-akatemia', 'teatterikorkeakoulu', 'kuvataideakatemia'] },
  { id: 'hanken', name: 'Hanken', short: 'Hanken', type: 'university', site: 'https://www.hanken.fi', match: ['hanken'] },
  { id: 'mpkk', name: 'Maanpuolustuskorkeakoulu', short: 'MPKK', type: 'university', site: 'https://maanpuolustuskorkeakoulu.fi', match: ['maanpuolustuskorkeakoulu'] },
  { id: 'metropolia', name: 'Metropolia', short: 'Metropolia', type: 'amk', site: 'https://www.metropolia.fi', match: ['metropolia'] },
  { id: 'haagahelia', name: 'Haaga-Helia', short: 'Haaga-Helia', type: 'amk', site: 'https://www.haaga-helia.fi', match: ['haaga-helia'] },
  { id: 'laurea', name: 'Laurea', short: 'Laurea', type: 'amk', site: 'https://www.laurea.fi', match: ['laurea'] },
  { id: 'arcada', name: 'Arcada', short: 'Arcada', type: 'amk', site: 'https://www.arcada.fi', match: ['arcada'] },
  { id: 'diak', name: 'Diakonia-ammattikorkeakoulu', short: 'Diak', type: 'amk', site: 'https://www.diak.fi', match: ['diakonia-ammattikorkeakoulu', 'diak '] },
  { id: 'humak', name: 'Humanistinen ammattikorkeakoulu', short: 'Humak', type: 'amk', site: 'https://www.humak.fi', match: ['humanistinen ammattikorkeakoulu', 'humak'] },
  { id: 'tuas', name: 'Turun ammattikorkeakoulu', short: 'TUAS', type: 'amk', site: 'https://www.turkuamk.fi', match: ['turun ammattikorkeakoulu', 'turku university of applied sciences', 'turku amk'] },
  { id: 'novia', name: 'Novia', short: 'Novia', type: 'amk', site: 'https://www.novia.fi', match: ['novia'] },
  { id: 'oamk', name: 'Oulun ammattikorkeakoulu', short: 'Oamk', type: 'amk', site: 'https://www.oamk.fi', match: ['oulun ammattikorkeakoulu', 'oamk'] },
  { id: 'jamk', name: 'Jyväskylän ammattikorkeakoulu', short: 'JAMK', type: 'amk', site: 'https://www.jamk.fi', match: ['jyväskylän ammattikorkeakoulu', 'jamk'] },
  { id: 'savonia', name: 'Savonia', short: 'Savonia', type: 'amk', site: 'https://www.savonia.fi', match: ['savonia'] },
  { id: 'karelia', name: 'Karelia-ammattikorkeakoulu', short: 'Karelia', type: 'amk', site: 'https://www.karelia.fi', match: ['karelia-ammattikorkeakoulu', 'karelia amk'] },
  { id: 'xamk', name: 'Kaakkois-Suomen ammattikorkeakoulu', short: 'Xamk', type: 'amk', site: 'https://www.xamk.fi', match: ['kaakkois-suomen ammattikorkeakoulu', 'xamk'] },
  { id: 'lab', name: 'LAB-ammattikorkeakoulu', short: 'LAB', type: 'amk', site: 'https://www.lab.fi', match: ['lab-ammattikorkeakoulu', 'lab university of applied sciences', 'lab amk'] },
  { id: 'hamk', name: 'Hämeen ammattikorkeakoulu', short: 'HAMK', type: 'amk', site: 'https://www.hamk.fi', match: ['hämeen ammattikorkeakoulu', 'hamk'] },
  { id: 'samk', name: 'Satakunnan ammattikorkeakoulu', short: 'SAMK', type: 'amk', site: 'https://www.samk.fi', match: ['satakunnan ammattikorkeakoulu', 'samk'] },
  { id: 'seamk', name: 'Seinäjoen ammattikorkeakoulu', short: 'SeAMK', type: 'amk', site: 'https://www.seamk.fi', match: ['seinäjoen ammattikorkeakoulu', 'seamk'] },
  { id: 'vamk', name: 'Vaasan ammattikorkeakoulu', short: 'VAMK', type: 'amk', site: 'https://www.vamk.fi', match: ['vaasan ammattikorkeakoulu', 'vamk'] },
  { id: 'centria', name: 'Centria-ammattikorkeakoulu', short: 'Centria', type: 'amk', site: 'https://www.centria.fi', match: ['centria'] },
  { id: 'kamk', name: 'Kajaanin ammattikorkeakoulu', short: 'KAMK', type: 'amk', site: 'https://www.kamk.fi', match: ['kajaanin ammattikorkeakoulu', 'kamk'] },
  { id: 'lapinamk', name: 'Lapin ammattikorkeakoulu', short: 'Lapin AMK', type: 'amk', site: 'https://www.lapinamk.fi', match: ['lapin ammattikorkeakoulu', 'lapin amk', 'lapland university of applied sciences'] },
  { id: 'polamk', name: 'Poliisiammattikorkeakoulu', short: 'Polamk', type: 'amk', site: 'https://polamk.fi', match: ['poliisiammattikorkeakoulu'] },
];

const metres = (a, b) => Math.hypot((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 111_320;
const fold = (text) => ` ${text.toLowerCase()} `;
const institutionOf = (name) => INSTITUTIONS.find((inst) => inst.match.some((m) => fold(name).includes(m.startsWith(' ') || m.endsWith(' ') ? m : m)));

const campuses = [];
for (const line of readFileSync(SOURCE, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const place = JSON.parse(line);
  const inst = institutionOf(place.name);
  if (!inst || !place.city) continue;
  const known = campuses.find((c) => c.institution === inst.id && metres(c, place) < SAME_CAMPUS_M);
  if (known) {
    if (!known.osm && place.osm) Object.assign(known, { name: place.name, lat: place.lat, lon: place.lon, osm: place.osm });
    continue;
  }
  if (!place.osm) continue;
  campuses.push({
    id: `${inst.id}-${campuses.filter((c) => c.institution === inst.id).length + 1}`,
    institution: inst.id,
    name: place.name,
    city: place.city,
    lat: Math.round(place.lat * 1e6) / 1e6,
    lon: Math.round(place.lon * 1e6) / 1e6,
    ...(place.osm ? { osm: place.osm } : {}),
  });
}
const used = new Set(campuses.map((c) => c.institution));
const institutions = INSTITUTIONS.filter((inst) => used.has(inst.id)).map(({ match, ...rest }) => rest);
writeFileSync(OUT, JSON.stringify({ institutions, campuses }));
console.log(`campuses: ${campuses.length} in ${new Set(campuses.map((c) => c.city)).size} cities, ${institutions.length} institutions`);
for (const inst of institutions) console.log(' ', inst.short.padEnd(12), campuses.filter((c) => c.institution === inst.id).map((c) => c.city).join(', '));
