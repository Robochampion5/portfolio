"""Turns the resume into the sheet of paper on the table in the drying line.

    pip install pymupdf pillow
    npm run resume

To update it, replace public/Adarsh_Singh_Resume.pdf and run this again. Any PDF with one A4 page will do.
It writes to src/assets/resume/:

    page-880.webp and so on   pictures of the page: for the sheet on the table, and to read it. The number is the width
    text.svg                  its text and its links, invisible, to lie on top: to select, to search, for screen readers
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
WIDTHS = 880, 1760, 2640  # pixels: a screen with one, two or three of them per point
PAPER = 244, 243, 240  # pure white would be too bright in a dark room. The same as in src/styles/resume.css


def short(number, digits):
    return re.sub(r"^(-?)0\.", r"\1.", f"{float(number):.{digits}f}".rstrip("0").rstrip(".") or "0")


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


def picture(page, width):
    times = max(1, round(3520 / width))  # drawn larger first, so that the edges are smooth
    scale = times * width / page.rect.width
    png = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False).tobytes("png")
    size = width, round(width * page.rect.height / page.rect.width)
    image = Image.open(io.BytesIO(png)).convert("RGB").resize(size, Image.LANCZOS)
    # sixteen steps from black to white look the same, and make the file much smaller
    return image.point([round(round(v / 255 * 15) / 15 * white) for white in PAPER for v in range(256)])


def main():
    document = pymupdf.open(PDF)
    if len(document) != 1:
        raise SystemExit(f"{PDF.name} has {len(document)} pages. The table has room for one.")
    page = document[0]
    if abs(page.rect.height / page.rect.width - 297 / 210) > 0.01:
        raise SystemExit("The sheet on the table is A4, and this page is not.")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "text.svg").write_text(words(page, hashlib.sha1(PDF.read_bytes()).hexdigest()))
    for width in WIDTHS:
        picture(page, width).save(OUT / f"page-{width}.webp", lossless=True, quality=100, method=6)
    for file in sorted(OUT.iterdir()):
        print(f"{file.relative_to(ROOT)}  {file.stat().st_size / 1000:.0f} kB")


if __name__ == "__main__":
    main()
