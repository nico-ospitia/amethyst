"""
The font of the password's dots: src/assets/fonts/dots.woff2, two characters with the same small circle.

Every browser hides a password behind a character. iPhones use ●, which Geist doesn't have, so it came from another font
and twice as big; the others use •. A smaller font-size is no way out: under 16 px, iPhones zoom in on the field.

    pip install fonttools brotli
    python3 tools/build_dots.py
"""
import math
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'fonts', 'dots.woff2')

# in thousandths of the font-size
RADIUS = 190
ADVANCE = 600
# Geist's own, so that the field measures the same with its dots as with letters; the dots go in the middle of a line
ASCENT, DESCENT, CAPS = 1005, -295, 710


def circle(cx, cy, r, parts=8):
    """In quadratic curves: a point on the circle every eighth, and the one that bends it in between."""
    pen, step = TTGlyphPen(None), 2 * math.pi / parts
    at = lambda a, d: (round(cx + d * math.cos(a)), round(cy - d * math.sin(a)))  # clockwise, as the filled ones go
    pen.moveTo(at(0, r))
    for i in range(parts):
        pen.qCurveTo(at((i + 0.5) * step, r / math.cos(step / 2)), at((i + 1) * step, r))
    pen.closePath()
    return pen.glyph()


font = FontBuilder(1000, isTTF=True)
font.updateHead(created=2_082_844_800, modified=2_082_844_800)  # 1970: the same bytes every time
font.setupGlyphOrder(['.notdef', 'dot'])
font.setupCharacterMap({0x2022: 'dot', 0x25CF: 'dot'})
font.setupGlyf({'.notdef': TTGlyphPen(None).glyph(), 'dot': circle(ADVANCE / 2, CAPS / 2, RADIUS)})
font.setupHorizontalMetrics({'.notdef': (ADVANCE, 0), 'dot': (ADVANCE, ADVANCE // 2 - RADIUS)})
font.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
font.setupOS2(sTypoAscender=ASCENT, sTypoDescender=DESCENT, sTypoLineGap=0, usWinAscent=ASCENT, usWinDescent=-DESCENT, sCapHeight=CAPS, fsSelection=192, version=4)
font.setupNameTable({'familyName': 'Dots', 'styleName': 'Regular'})
font.setupPost()
font.font.flavor = 'woff2'
font.save(OUT)
print(os.path.getsize(OUT), 'bytes')
