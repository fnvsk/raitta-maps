import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ICONS = join(ROOT, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons');
const OUT = join(ROOT, 'native', 'app', 'src', 'main', 'java', 'fi', 'raitta', 'next', 'ui', 'Lucide.kt');

const NAMES = [
  'search', 'settings', 'layers', 'navigation', 'locate-fixed', 'map', 'signpost', 'route', 'heart', 'chevron-down', 'chevron-right', 'chevron-left',
  'chevrons-down-up', 'chevrons-up-down', 'x', 'history', 'map-pin', 'building', 'building-2', 'plane', 'train-front', 'tram-front', 'bus', 'ship',
  'clock', 'star', 'check', 'trash-2', 'message-square-text', 'snowflake', 'tree-pine', 'graduation-cap', 'school', 'shopping-basket', 'utensils',
  'landmark', 'circle-alert', 'wifi-off', 'radio', 'arrow-left', 'arrow-up-down', 'share-2', 'phone', 'globe', 'compass', 'footprints', 'loader-circle',
  'refresh-cw', 'train-front-tunnel', 'trees', 'ticket', 'info', 'zap', 'fuel', 'calendar', 'link-2', 'mail', 'external-link', 'moon', 'sun', 'languages',
  'car', 'arrow-right', 'chevron-up', 'plus', 'minus', 'flag', 'circle-dot', 'volume-2', 'volume-x', 'construction', 'triangle-alert', 'camera', 'shield',
  'battery-charging', 'plug', 'calendar-days', 'bell', 'eye', 'eye-off', 'box', 'sparkles', 'circle-check', 'arrow-up', 'corner-up-left', 'corner-up-right',
  'list', 'sliders-horizontal', 'timer', 'gauge', 'users', 'coffee', 'circle-x', 'arrow-down-up', 'pencil', 'copy', 'image', 'locate', 'scan-line',
  'arrow-up-left', 'arrow-up-right', 'rotate-cw', 'rotate-ccw', 'git-merge', 'list-ordered', 'car-front', 'circle-parking', 'wrench', 'octagon-x', 'house', 'briefcase-business', 'dumbbell',
];

const num = (value) => Number(value);

function circle({ cx, cy, r }) {
  const [x, y, radius] = [num(cx), num(cy), num(r)];
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0`;
}

function rect({ x = 0, y = 0, width, height, rx, ry }) {
  const [left, top, w, h] = [num(x), num(y), num(width), num(height)];
  const r = Math.min(num(rx ?? ry ?? 0), w / 2, h / 2);
  if (!r) return `M${left} ${top}h${w}v${h}h${-w}z`;
  return `M${left + r} ${top}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
}

function toPath([tag, attrs]) {
  if (tag === 'path') return attrs.d;
  if (tag === 'circle') return circle(attrs);
  if (tag === 'rect') return rect(attrs);
  if (tag === 'line') return `M${attrs.x1} ${attrs.y1}L${attrs.x2} ${attrs.y2}`;
  if (tag === 'polyline' || tag === 'polygon') {
    const points = attrs.points.trim().split(/[\s,]+/);
    let d = `M${points[0]} ${points[1]}`;
    for (let i = 2; i < points.length; i += 2) d += `L${points[i]} ${points[i + 1]}`;
    return tag === 'polygon' ? `${d}z` : d;
  }
  if (tag === 'ellipse') {
    const [cx, cy, rx, ry] = [num(attrs.cx), num(attrs.cy), num(attrs.rx), num(attrs.ry)];
    return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`;
  }
  throw new Error(`Unsupported ${tag}`);
}

const camel = (name) => name.replace(/(^|-)(\w)/g, (_, __, letter) => letter.toUpperCase());

const lines = [
  'package fi.raitta.next.ui',
  '',
  'import androidx.compose.ui.graphics.vector.ImageVector',
  '',
  'object Lucide {',
];
for (const name of NAMES) {
  let file = `${name}.mjs`;
  if (!existsSync(join(ICONS, file))) {
    console.warn(`missing icon ${name}`);
    continue;
  }
  const alias = readFileSync(join(ICONS, file), 'utf8').match(/export \{ default \} from '\.\/([\w-]+\.mjs)'/);
  if (alias) file = alias[1];
  const { __iconData } = await import(pathToFileURL(join(ICONS, file)).href);
  const paths = __iconData.node.map(toPath).map((d) => `"${d}"`).join(', ');
  lines.push(`    val ${camel(name)}: ImageVector by lazy { lucide("${name}", ${paths}) }`);
}
lines.push('}', '');
writeFileSync(OUT, lines.join('\n'));
console.log(`${NAMES.length} icons`);
