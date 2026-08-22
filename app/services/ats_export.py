"""DOCX / PDF exporters for the ATS Template engine.

Styling is per-template (fonts, accent color, density) but always ATS-safe:
single column, standard headings, no tables/graphics. Falls back to a
.unavailable.txt note if the library is missing.
"""
import re

from .resume_checker import SECTION_ALIASES

_HEADER_SET = {a.upper() for v in SECTION_ALIASES.values() for a in v} | {
    "achievements", "professional summary", "career objective"}
_CANON_KEYS = {k for k in SECTION_ALIASES} | {"achievements"}

_STYLES = {
    "classic":  {"body_font": "Calibri",  "head_font": "Calibri",
                 "accent": (0x1F, 0x3A, 0x5F), "size": 10.5, "pdf_body": "Helvetica",
                 "pdf_head": "Helvetica-Bold", "center": True},
    "technical": {"body_font": "Segoe UI", "head_font": "Arial",
                  "accent": (0x0B, 0x5C, 0x63), "size": 10.5, "pdf_body": "Helvetica",
                  "pdf_head": "Helvetica-Bold", "center": False},
    "fresher":  {"body_font": "Georgia",   "head_font": "Georgia",
                 "accent": (0x3B, 0x2F, 0x63), "size": 10.5, "pdf_body": "Times-Roman",
                 "pdf_head": "Times-Bold", "center": True},
    "compact":  {"body_font": "Arial",     "head_font": "Arial",
                 "accent": (0x33, 0x33, 0x33), "size": 9.5, "pdf_body": "Helvetica",
                 "pdf_head": "Helvetica-Bold", "center": False},
}


def _is_heading(line):
    up = line.strip().rstrip(":")
    return up.lower() in {a for v in SECTION_ALIASES.values() for a in v} or \
        up.lower() in _CANON_KEYS or up.lower() in _HEADER_SET or \
        (up.isupper() and up.lower() in _HEADER_SET)


def write_docx(text, title, template_id, path):
    try:
        from docx import Document
        from docx.enum.text import WD_ALIGN_PARAGRAPH
        from docx.shared import Pt, RGBColor
    except ImportError:
        with open(path + ".unavailable.txt", "w") as fh:
            fh.write("python-docx not installed")
        return
    st = _STYLES[template_id]

    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = st["body_font"]
    style.font.size = Pt(st["size"])

    first = True
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if first:  # candidate name
            p = doc.add_paragraph()
            run = p.add_run(line)
            run.bold = True
            run.font.size = Pt(st["size"] + 7)
            run.font.name = st["head_font"]
            run.font.color.rgb = RGBColor(*st["accent"])
            if st["center"]:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            first = False
            continue
        if _is_heading(line):
            h = doc.add_heading(line.rstrip(":"), level=2)
            for run in h.runs:
                run.font.color.rgb = RGBColor(*st["accent"])
                run.font.name = st["head_font"]
        elif re.match(r"^[•·\-*▪◦–—]\s", line):
            doc.add_paragraph(re.sub(r"^[•·\-*▪◦–—]+\s*", "", line), style="List Bullet")
        else:
            p = doc.add_paragraph(line)
            if st["center"] and ("@" in line or "·" in line) and len(line) < 90:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.save(path)


def write_pdf(text, title, template_id, path):
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle
        from reportlab.lib.units import cm
        from reportlab.lib import colors
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
    except ImportError:
        with open(path + ".unavailable.txt", "w") as fh:
            fh.write("reportlab not installed")
        return
    st = _STYLES[template_id]
    accent = colors.Color(*(c / 255 for c in st["accent"]))
    align = 1 if st["center"] else 0

    doc = SimpleDocTemplate(path, pagesize=A4,
                            leftMargin=1.7 * cm, rightMargin=1.7 * cm,
                            topMargin=1.4 * cm, bottomMargin=1.4 * cm)
    h_name = ParagraphStyle("name", fontName=st["pdf_head"], fontSize=st["size"] + 8,
                            textColor=accent, spaceAfter=4, alignment=align)
    h_sec = ParagraphStyle("sec", fontName=st["pdf_head"], fontSize=st["size"] + 1,
                           textColor=accent, spaceBefore=8, spaceAfter=2)
    body = ParagraphStyle("body", fontName=st["pdf_body"], fontSize=st["size"],
                          leading=st["size"] + 3, spaceAfter=1)
    bullet = ParagraphStyle("bullet", parent=body, leftIndent=14, bulletIndent=4)

    story = []
    first = True
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        esc = (line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
        if first:
            story.append(Paragraph(esc, h_name))
            first = False
            continue
        if _is_heading(line):
            story.append(Paragraph(esc, h_sec))
        elif re.match(r"^[•·\-*▪◦–—]\s", line):
            story.append(Paragraph(re.sub(r"^[•·\-*▪◦–—]+\s*", "• ", esc), bullet))
        else:
            story.append(Paragraph(esc, body))
    story.append(Spacer(1, 10))
    foot = ParagraphStyle("foot", fontName="Helvetica-Oblique", fontSize=7.5,
                          textColor=colors.grey)
    from datetime import datetime
    story.append(Paragraph(
        f"Reformatted by TruthLens AI ATS Templates · {datetime.now():%d %b %Y}. "
        "Content is unchanged from your resume except [scaffold] lines — edit those before applying.", foot))
    doc.build(story)
