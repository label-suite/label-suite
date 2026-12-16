"""Replace every <text> element of a logo SVG with <path> glyph outlines.

Usage (no project dependency; fonttools and uharfbuzz are fetched on the fly):

    uv run --with fonttools --with uharfbuzz python -I \
        scripts/brand/outline-logo.py SRC.svg DST.svg FONTS_DIR

FONTS_DIR must hold the two OFL font files named in design/system/brand.md
(CrimsonPro-wght.ttf and AtkinsonHyperlegible-Regular.ttf). The fonts are not
kept in the repository.
"""

import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)


def num(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".")


def load_font(fonts_dir: Path, tmp_dir: Path, family: str, weight: int):
    """Return (TTFont, harfbuzz font) for the requested family and weight."""
    if "Crimson" in family:
        font = TTFont(fonts_dir / "CrimsonPro-wght.ttf")
        font = instancer.instantiateVariableFont(font, {"wght": weight})
        name = f"crimson-{weight}.ttf"
    else:
        if weight != 400:
            raise SystemExit("Atkinson Hyperlegible is only bundled in Regular (400)")
        font = TTFont(fonts_dir / "AtkinsonHyperlegible-Regular.ttf")
        name = "atkinson-400.ttf"
    path = tmp_dir / name
    font.save(path)
    return TTFont(path), hb.Font(hb.Face(path.read_bytes()))


def outline_text(
    el: ET.Element, fonts: dict, fonts_dir: Path, tmp_dir: Path
) -> ET.Element:
    text = " ".join("".join(el.itertext()).split())
    x, y = float(el.get("x")), float(el.get("y"))
    size = float(el.get("font-size"))
    weight = int(el.get("font-weight", "400"))
    family = el.get("font-family")
    key = (("Crimson" in family), weight)
    if key not in fonts:
        fonts[key] = load_font(fonts_dir, tmp_dir, family, weight)
    ttfont, hbfont = fonts[key]
    scale = size / ttfont["head"].unitsPerEm

    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(hbfont, buf, {"kern": True, "liga": True})

    # dominant-baseline="middle" sits the middle of the x-height on y.
    if el.get("dominant-baseline") == "middle":
        y += ttfont["OS/2"].sxHeight * scale / 2

    glyph_set = ttfont.getGlyphSet()
    order = ttfont.getGlyphOrder()
    commands = []
    pen_x = 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        pen = SVGPathPen(glyph_set, ntos=num)
        origin_x = x + (pen_x + pos.x_offset) * scale
        transform = (scale, 0, 0, -scale, origin_x, y - pos.y_offset * scale)
        glyph_set[order[info.codepoint]].draw(TransformPen(pen, transform))
        commands.append(pen.getCommands())
        pen_x += pos.x_advance

    return ET.Element(
        f"{{{SVG_NS}}}path",
        {"d": "".join(commands), "fill": el.get("fill"), "aria-label": text},
    )


def walk(parent: ET.Element, fonts: dict, fonts_dir: Path, tmp_dir: Path) -> None:
    for index, el in enumerate(list(parent)):
        if el.tag == f"{{{SVG_NS}}}text":
            parent[index] = outline_text(el, fonts, fonts_dir, tmp_dir)
        else:
            walk(el, fonts, fonts_dir, tmp_dir)


def main() -> None:
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    src, dst, fonts_dir = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    tree = ET.parse(src)
    with tempfile.TemporaryDirectory() as tmp:
        walk(tree.getroot(), {}, fonts_dir, Path(tmp))
    tree.write(dst, xml_declaration=False, encoding="unicode")


if __name__ == "__main__":
    main()
