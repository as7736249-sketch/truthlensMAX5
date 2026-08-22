"""Resume Fixer — applies the checker's mechanical fixes, rewrites weak bullet
openers with strong action verbs, scaffolds missing sections, and exports the
corrected resume as DOCX and PDF."""
import os
import re
import secrets
from datetime import datetime

from .resume_checker import (ACTION_VERBS, COMMON_TYPOS, SECTION_ALIASES,
                             WEAK_OPENERS)

VERB_POOL = ["Spearheaded", "Engineered", "Orchestrated", "Delivered",
             "Optimized", "Automated", "Designed", "Launched", "Streamlined",
             "Architected", "Accelerated", "Drove"]

# gerund → past tense so "Responsible for building X" → "Built X"
GERUND_MAP = {
    "building": "Built", "improving": "Improved", "testing": "Tested",
    "managing": "Managed", "developing": "Developed", "creating": "Created",
    "writing": "Wrote", "maintaining": "Maintained", "designing": "Designed",
    "implementing": "Implemented", "leading": "Led", "training": "Trained",
    "analyzing": "Analyzed", "analysing": "Analysed", "handling": "Handled",
    "coordinating": "Coordinated", "supporting": "Supported", "working": "Drove",
    "using": "Utilized", "making": "Made", "running": "Ran", "fixing": "Fixed",
    "optimizing": "Optimized", "automating": "Automated", "driving": "Drove",
    "launching": "Launched", "mentoring": "Mentored", "reviewing": "Reviewed",
    "documenting": "Documented", "deploying": "Deployed", "monitoring": "Monitored",
    "assisting": "Assisted", "conducting": "Conducted", "preparing": "Prepared",
}

ACRONYMS = {"api": "API", "apis": "APIs", "rest": "REST", "sql": "SQL",
            "html": "HTML", "css": "CSS", "ui": "UI", "ux": "UX", "aws": "AWS",
            "gst": "GST", "hr": "HR", "crm": "CRM", "seo": "SEO", "erp": "ERP",
            "kpi": "KPI", "saas": "SaaS", "ci/cd": "CI/CD", "ml": "ML", "ai": "AI"}

TECH_CASING = {"mysql": "MySQL", "postgresql": "PostgreSQL", "mongodb": "MongoDB",
               "javascript": "JavaScript", "typescript": "TypeScript", "python": "Python",
               "opencv": "OpenCV", "pytorch": "PyTorch", "tensorflow": "TensorFlow",
               "github": "GitHub", "linkedin": "LinkedIn", "nodejs": "Node.js",
               "scikit-learn": "scikit-learn", "powerpoint": "PowerPoint",
               "java": "Java", "react": "React", "angular": "Angular", "vue": "Vue",
               "flask": "Flask", "django": "Django", "docker": "Docker", "git": "Git",
               "linux": "Linux", "kubernetes": "Kubernetes", "numpy": "NumPy",
               "excel": "Excel", "tally": "Tally", "figma": "Figma", "matlab": "MATLAB",
               "autocad": "AutoCAD", "photoshop": "Photoshop", "illustrator": "Illustrator"}


def _polish_casing(text):
    def _sub(m):
        w = m.group(0)
        lw = w.lower()
        if lw in TECH_CASING:
            return TECH_CASING[lw]
        if lw in ACRONYMS:
            return ACRONYMS[lw]
        return w
    return re.sub(r"\b[A-Za-z][A-Za-z./+\-]*\b", _sub, text)

SECTION_TEMPLATES = {
    "summary":      "SUMMARY\n[2–3 lines: your role, years of experience, and 1 headline achievement with a number.]",
    "experience":   "EXPERIENCE\nJob Title — Company, City\nMon YYYY – Mon YYYY\n• [Achievement with a metric — what you did + the measurable result]",
    "education":    "EDUCATION\nDegree, Major — University Name\nYYYY – YYYY | GPA / Percentage",
    "skills":       "SKILLS\n[6–10 comma-separated skills, grouped: e.g. Languages: Python, SQL | Tools: Git, Docker]",
    "projects":     "PROJECTS\nProject Name — tech stack\n• [What it does, your contribution, one measurable outcome]",
}


def _fix_line(line, changes):
    """Apply mechanical fixes to one line; returns corrected line."""
    original = line
    out = line

    # double spaces / tabs
    out = re.sub(r"[ \t]{2,}", " ", out)

    # repeated words (case-insensitive, keep first)
    def _dedup(m):
        return m.group(1)
    out = re.sub(r"\b([A-Za-z]{3,})\s+\1\b", _dedup, out, flags=re.I)

    # typo dictionary
    for typo, fix in COMMON_TYPOS.items():
        out = re.sub(rf"\b{typo}\b", fix, out, flags=re.I)

    # acronym & tech-term casing ("apis" → "APIs", "mysql" → "MySQL")
    out = _polish_casing(out)

    # capitalize true sentence starts
    if out[:1].islower() and len(out.split()) > 3 and not out.startswith(("•", "-", "*")):
        out = out[0].upper() + out[1:]

    if out != original:
        changes.append({"type": "mechanics", "before": original.strip(),
                        "after": out.strip()})
    return out


def _rewrite_bullet(line, verb_cycle, changes):
    """Replace weak openers with strong verbs. Returns (line, changed?)."""
    stripped = re.sub(r"^([•\-\*▪◦]+\s*)", "", line)
    prefix = line[: len(line) - len(stripped)] if stripped != line else ""
    low = stripped.lower()

    for phrase, strong in WEAK_OPENERS:
        if low.startswith(phrase):
            remainder = stripped[len(phrase):].strip()
            words = remainder.split(None, 1)
            first = words[0].lower().strip(",.") if words else ""
            rest = words[1] if len(words) > 1 else ""
            if first in GERUND_MAP:
                # "Responsible for building REST APIs" → "• Built REST APIs."
                new = f"{prefix or '• '}{GERUND_MAP[first]} {rest}".strip()
            else:
                verb = strong if strong not in ("Spearheaded", "Delivered", "Led", "Owned", "Drove") \
                    else next(verb_cycle)
                new = f"{prefix or '• '}{verb} {remainder}"
            new = _polish_casing(new)
            if not new.rstrip().endswith((".", "!")):
                new = new.rstrip() + "."
            changes.append({"type": "rewrite", "before": line.strip(),
                            "after": new.strip()})
            return new, True

    # bullet missing terminal punctuation
    if (prefix or line.lstrip().startswith(("•", "-", "*"))) and \
            len(stripped.split()) > 4 and not stripped.rstrip().endswith((".", "!", "?")):
        new = line.rstrip() + "."
        changes.append({"type": "punctuation", "before": line.strip(),
                        "after": new.strip()})
        return new, True
    return line, False


def fix_resume(text, export_folder, base_name="resume"):
    """Return dict with corrected text, change list, and export tokens."""
    changes = []
    verb_cycle = iter(VERB_POOL * 20)
    lines = text.splitlines()
    fixed_lines = []

    for line in lines:
        if not line.strip():
            fixed_lines.append("")
            continue
        fixed, changed = _rewrite_bullet(line, verb_cycle, changes)
        if not changed:
            fixed = _fix_line(line, changes)
        fixed_lines.append(fixed)

    fixed_text = "\n".join(fixed_lines)

    # scaffold missing core sections
    lower = fixed_text.lower()
    added_sections = []
    for sec in ("summary", "experience", "education", "skills"):
        if not any(re.search(rf"\b{re.escape(a)}\b", lower) for a in SECTION_ALIASES[sec]):
            fixed_text += "\n\n" + SECTION_TEMPLATES[sec] + "\n"
            added_sections.append(sec.title())
            changes.append({"type": "section",
                            "before": f"(missing {sec.title()} section)",
                            "after": f"Added a {sec.title()} section with fill-in template."})

    token = secrets.token_urlsafe(10)
    title_guess = _guess_name(lines)
    docx_path = os.path.join(export_folder, f"{token}.docx")
    pdf_path = os.path.join(export_folder, f"{token}.pdf")
    _write_docx(fixed_text, title_guess, docx_path)
    _write_pdf(fixed_text, title_guess, pdf_path)

    return {
        "ok": True,
        "token": token,
        "title": title_guess,
        "changes": changes[:40],
        "change_count": len(changes),
        "sections_added": added_sections,
        "corrected_preview": fixed_text[:6000],
        "corrected_text_full": fixed_text,
        "corrected_text_words": len(fixed_text.split()),
        "download_docx": f"/api/download/{token}.docx",
        "download_pdf": f"/api/download/{token}.pdf",
        "note": ("Sections marked [in brackets] are templates — replace them "
                 "with your real details before submitting anywhere."),
    }


def _guess_name(lines):
    for line in lines[:6]:
        s = line.strip()
        if 2 <= len(s.split()) <= 4 and not re.search(r"[@\d•]", s) and \
                all(w[:1].isupper() for w in s.split() if w.isalpha()):
            return s.title()
    return "Resume"


# --------------------------------------------------------------------------
# exporters
# --------------------------------------------------------------------------
def _write_docx(text, title, path):
    try:
        from docx import Document
        from docx.enum.text import WD_ALIGN_PARAGRAPH
        from docx.shared import Pt, RGBColor
    except ImportError:
        with open(path + ".unavailable.txt", "w") as fh:
            fh.write("python-docx not installed")
        return

    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.font.size = Pt(10.5)

    name = doc.add_heading(title, level=0)
    name.alignment = WD_ALIGN_PARAGRAPH.CENTER

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line == title or line.title() == title.title():
            continue
        is_heading = (line.isupper() and 3 <= len(line) <= 40) or \
            (len(line.split()) <= 4 and line.rstrip(":").title() == line.rstrip(":")
             and line.split()[0][:-1].strip(":").lower() in
             {a for v in SECTION_ALIASES.values() for a in v})
        if is_heading:
            h = doc.add_heading(line.rstrip(":").title(), level=2)
            for run in h.runs:
                run.font.color.rgb = RGBColor(0x1F, 0x3A, 0x5F)
        elif re.match(r"^[•\-\*▪◦]", line):
            doc.add_paragraph(re.sub(r"^[•\-\*▪◦]+\s*", "", line),
                              style="List Bullet")
        else:
            doc.add_paragraph(line)
    doc.save(path)


def _write_pdf(text, title, path):
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle
        from reportlab.lib.units import cm
        from reportlab.lib import colors
        from reportlab.platypus import (Paragraph, SimpleDocTemplate, Spacer)
    except ImportError:
        with open(path + ".unavailable.txt", "w") as fh:
            fh.write("reportlab not installed")
        return

    doc = SimpleDocTemplate(path, pagesize=A4,
                            leftMargin=2 * cm, rightMargin=2 * cm,
                            topMargin=1.6 * cm, bottomMargin=1.6 * cm)
    h_name = ParagraphStyle("name", fontName="Helvetica-Bold", fontSize=18,
                            textColor=colors.HexColor("#1F3A5F"), spaceAfter=8)
    h_sec = ParagraphStyle("sec", fontName="Helvetica-Bold", fontSize=11.5,
                           textColor=colors.HexColor("#1F3A5F"),
                           spaceBefore=10, spaceAfter=3)
    body = ParagraphStyle("body", fontName="Helvetica", fontSize=10,
                          leading=13.5, spaceAfter=2)
    bullet = ParagraphStyle("bullet", parent=body, leftIndent=14,
                            bulletIndent=4)

    story = [Paragraph(title, h_name)]
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line == title:
            continue
        esc = (line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
        if line.isupper() and 3 <= len(line) <= 40:
            story.append(Paragraph(esc.title(), h_sec))
        elif re.match(r"^[•\-\*▪◦]", line):
            story.append(Paragraph("• " + re.sub(r"^[•\-\*▪◦]+\s*", "", esc), bullet))
        else:
            story.append(Paragraph(esc, body))
    story.append(Spacer(1, 12))
    foot = ParagraphStyle("foot", fontName="Helvetica-Oblique", fontSize=7.5,
                          textColor=colors.grey)
    story.append(Paragraph(
        f"Auto-corrected by TruthLens AI · {datetime.now():%d %b %Y}. "
        "Review bracketed [placeholder] text before submitting.", foot))
    doc.build(story)
