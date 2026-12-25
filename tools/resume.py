"""Turns the resume into the sheet of paper on the table in the drying line.

    pip install pymupdf pillow
    npm run resume

To update it, replace public/Adarsh_Singh_Resume.pdf and run this again. Any PDF with one A4 page will do.
It writes three files to src/assets/resume/:

    page.svg   the page as shapes, so it is sharp at any size
    text.svg   its text and its links, invisible, to lie on top of it: to select, to search and for screen readers
    page.webp  a picture of it, for the paper on the table
"""

import hashlib
import io
import re
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / "public" / "Adarsh_Singh_Resume.pdf"
OUT = ROOT / "src" / "assets" / "resume"
PICTURE = 1400  # pixels: how wide page.webp is


def short(number, digits):
    return re.sub(r"^(-?)0\.", r"\1.", f"{float(number):.{digits}f}".rstrip("0").rstrip(".") or "0")


def shapes(page):
    """PyMuPDF draws every letter in a grid of 1 by 1 with many decimals. A grid of 1000 needs none of them."""
    svg = page.get_svg_image(text_as_path=True)
    names = {}

    def outline(match):
        name = names.setdefault(match[1], f"g{len(names)}")
        d = re.sub(r"-?\d*\.?\d+(?:e-?\d+)?", lambda n: f" {round(float(n[0]) * 1000)}", match[2])
        d = re.sub(r"([A-Za-z,]) ", r"\1", d).replace(" -", "-").strip()
        return f'<path id="{name}" d="{d}"/>'

    def letter(match):
        a, _, _, d, x, y = (float(v) for v in match[2].split(","))
        place = f"matrix({short(a / 1000, 5)} 0 0 {short(d / 1000, 5)} {short(x, 2)} {short(y, 2)})"
        return f'<use href="#{names[match[1]]}" transform="{place}"{match[3]}/>'

    svg = re.sub(r'<path id="(font_\w+)" d="([^"]*)"/>', outline, svg)
    svg = re.sub(r'<use data-text="[^"]*" xlink:href="#(font_\w+)" transform="matrix\(([^)]*)\)"([^/]*)/>', letter, svg)
    svg = re.sub(r' xmlns:(xlink|inkscape)="[^"]*"| version="1.1"', "", svg)
    assert "font_" not in svg, "PyMuPDF writes its letters in another way now"
    return svg.replace("\n", "") + "\n"


def words(page, of):
    """One <text> per line. Every letter gets the place it has on the page, whatever font the browser uses here."""
    width, height = page.rect.width, page.rect.height
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {short(width, 2)} {short(height, 2)}" data-pdf="{of}">']
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            letters = [(c["c"], c["origin"], span["size"]) for span in line["spans"] for c in span["chars"]]
            text = re.sub(r"\s", " ", "".join(c for c, _, _ in letters))
            if not text.strip():
                continue
            first = len(text) - len(text.lstrip())
            last = len(text.rstrip())
            size = max(z for _, _, z in letters)
            places = " ".join(short(x, 1) for _, (x, _), _ in letters[first:last])
            # the space at the end keeps two lines apart when they are copied
            out.append(
                f'<text y="{short(letters[first][1][1], 1)}" font-size="{short(size, 1)}" x="{places}">'
                f"{escape(text[first:last])} </text>"
            )
    for link in page.get_links():
        if "uri" not in link:
            continue
        box = link["from"]
        label = " ".join(page.get_textbox(box).split()).strip(",;:.")
        out.append(
            f'<a href={quoteattr(link["uri"])} target="_blank" rel="noopener" aria-label={quoteattr(label)}>'
            f'<rect x="{short(box.x0, 1)}" y="{short(box.y0, 1)}" '
            f'width="{short(box.width, 1)}" height="{short(box.height, 1)}"/></a>'
        )
    return "\n".join([*out, "</svg>", ""])


def picture(page):
    scale = 2 * PICTURE / page.rect.width
    png = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False).tobytes("png")
    image = Image.open(io.BytesIO(png)).convert("L")
    image = image.resize((PICTURE, round(PICTURE * page.rect.height / page.rect.width)), Image.LANCZOS)
    # eight greys are enough for black letters on white, and make a smaller file
    return image.point(lambda v: round(round(v / 255 * 7) / 7 * 255))


def main():
    document = pymupdf.open(PDF)
    if len(document) != 1:
        raise SystemExit(f"{PDF.name} has {len(document)} pages. The table has room for one.")
    page = document[0]
    if abs(page.rect.height / page.rect.width - 297 / 210) > 0.01:
        raise SystemExit("The sheet on the table is A4, and this page is not.")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "page.svg").write_text(shapes(page))
    (OUT / "text.svg").write_text(words(page, hashlib.sha1(PDF.read_bytes()).hexdigest()))
    picture(page).save(OUT / "page.webp", lossless=True, quality=100, method=6)
    for file in sorted(OUT.iterdir()):
        print(f"{file.relative_to(ROOT)}  {file.stat().st_size / 1000:.0f} kB")


if __name__ == "__main__":
    main()
