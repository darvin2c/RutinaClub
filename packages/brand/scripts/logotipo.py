"""Pasa el logotipo «Rutina Club» a trazos SVG.

Usa Bricolage Grotesque (OFL) en peso 800, tamaño óptico 96 y ancho 100,
con el interletrado del logotipo (-0,02 em). Escribe src/logotipo.json.

Uso: python scripts/logotipo.py <BricolageGrotesque[opsz,wdth,wght].ttf>
Requiere: pip install fonttools uharfbuzz
"""

import io
import json
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

TEXTO = "Rutina Club"
TRACK = -0.02

fuente = TTFont(sys.argv[1])
inst = instantiateVariableFont(fuente, {"wght": 800, "opsz": 96, "wdth": 100})
buf = io.BytesIO()
inst.save(buf)
datos = buf.getvalue()
fuente = TTFont(io.BytesIO(datos))
upm = fuente["head"].unitsPerEm
os2 = fuente["OS/2"]
glifos = fuente.getGlyphSet()
orden = fuente.getGlyphOrder()

hbf = hb.Font(hb.Face(datos))
b = hb.Buffer()
b.add_str(TEXTO)
b.guess_segment_properties()
hb.shape(hbf, b, {"kern": True, "liga": True})

pen = SVGPathPen(glifos)
x = 0.0
for info, pos in zip(b.glyph_infos, b.glyph_positions):
    nombre = orden[info.codepoint]
    # y hacia abajo: la línea base queda en y = 0
    glifos[nombre].draw(TransformPen(pen, (1, 0, 0, -1, x + pos.x_offset, -pos.y_offset)))
    x += pos.x_advance + TRACK * upm
ancho = x - TRACK * upm

# caja real de la tinta
from fontTools.pens.boundsPen import BoundsPen

bp = BoundsPen(glifos)
x = 0.0
for info, pos in zip(b.glyph_infos, b.glyph_positions):
    glifos[orden[info.codepoint]].draw(TransformPen(bp, (1, 0, 0, -1, x + pos.x_offset, -pos.y_offset)))
    x += pos.x_advance + TRACK * upm
x0, y0, x1, y1 = bp.bounds

salida = {
    "texto": TEXTO,
    "fuente": "Bricolage Grotesque 800, opsz 96, wdth 100, interletrado -0,02 em",
    "upm": upm,
    "altoMayusculas": os2.sCapHeight,
    "altoX": os2.sxHeight,
    "tinta": {"x0": round(x0, 1), "y0": round(y0, 1), "x1": round(x1, 1), "y1": round(y1, 1)},
    "avance": round(ancho, 1),
    "d": pen.getCommands(),
}
Path(__file__).resolve().parent.parent.joinpath("src", "logotipo.json").write_text(
    json.dumps(salida, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print({k: v for k, v in salida.items() if k != "d"})
