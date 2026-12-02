import io
import os
import sys

from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = os.path.join(ROOT, 'node_modules', '@fontsource-variable', 'inter', 'files')
OUT = os.path.join(ROOT, 'native', 'app', 'src', 'main', 'res', 'font')
SUBSETS = ['latin', 'latin-ext', 'cyrillic']
WEIGHTS = [400, 500, 600, 700, 800]

os.makedirs(OUT, exist_ok=True)
tmp = os.path.join(ROOT, 'native', 'build', 'fonts')
os.makedirs(tmp, exist_ok=True)

for weight in WEIGHTS:
    parts = []
    for subset in SUBSETS:
        font = TTFont(os.path.join(FILES, f'inter-{subset}-wght-normal.woff2'))
        font.flavor = None
        static = instantiateVariableFont(font, {'wght': weight})
        path = os.path.join(tmp, f'{subset}-{weight}.ttf')
        static.save(path)
        parts.append(path)
    merged = Merger().merge(parts)
    target = os.path.join(OUT, f'inter_{weight}.ttf')
    merged.save(target)
    print(target, os.path.getsize(target))
sys.exit(0)
