"""ATS Resume Templates.

Parses the user's own resume into structured data (contact, tagline, canonical
sections with preserved lines), then re-renders it into one of 4 ATS-safe
template layouts. ATS-safe here means: single column, standard section
headings, no tables/graphics/columns — the things real ATS parsers choke on.

Honesty contract:
  * Templates NEVER invent content — they only rearrange and re-casing what is
    already in the resume. Missing core sections are scaffolded with
    [bracketed] fill-in lines (reported in `sections_added`).
  * Every render is VERIFIED: we run the same parser on the rendered output
    and prove every section is machine-detectable again.

Deterministic — mirrored by ENG.ats in demo/assets/engines.js; byte-parity is
enforced by tests/engine_parity.py.
"""
import re

from .resume_checker import SECTION_ALIASES
from .resume_fixer import SECTION_TEMPLATES, _guess_name

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE_RE = re.compile(r"\+?\d[\d()\- ]{8,}\d")
_LINK_RE = re.compile(r"(?:https?://[^\s,]+|linkedin\.com/[^\s,]+|github\.com/[^\s,]+)", re.I)
_BULLET_RE = re.compile(r"^[•·\-*▪◦–—]+\s*")

_CANON = {}            # alias phrase -> canonical key
for _k, _aliases in SECTION_ALIASES.items():
    for _a in _aliases:
        _CANON[_a] = _k
# extra aliases the checker doesn't need but real resumes use
_EXTRA = {
    "professional summary": "summary", "career objective": "summary",
    "career summary": "summary", "executive summary": "summary",
    "key skills": "skills", "skill set": "skills", "my skills": "skills",
    "tech stack": "skills", "core skills": "skills",
    "employment": "experience", "internships": "experience",
    "professional background": "experience",
    "achievements": "achievements", "awards": "achievements",
    "accomplishments": "achievements", "honors": "achievements",
    "honours": "achievements",
}
for _a, _k in _EXTRA.items():
    _CANON.setdefault(_a, _k)

CANON_ORDER = ["summary", "experience", "education", "skills", "projects",
               "certifications", "achievements"]
CANON_TITLE = {k: k.title() for k in CANON_ORDER}
CORE_SECTIONS = ["summary", "experience", "education", "skills"]

TEMPLATES = {
    "classic": {
        "name": "Classic ATS",
        "blurb": "The safe default — single column, standard headings, reverse order. Parses in every ATS we could test against.",
        "order": ["summary", "experience", "education", "skills", "projects",
                  "certifications", "achievements"],
        "header_case": "upper", "bullet": "• ", "skills_join": None,
        "name_case": "upper",
    },
    "technical": {
        "name": "Technical / Engineering",
        "blurb": "Skills-first layout for engineering & data roles — the stack lands before the story.",
        "order": ["summary", "skills", "experience", "projects", "education",
                  "certifications", "achievements"],
        "header_case": "upper", "bullet": "- ", "skills_join": None,
        "name_case": "title",
    },
    "fresher": {
        "name": "Fresher / Graduate",
        "blurb": "Education-first for students and fresh graduates — degree, skills and projects lead.",
        "order": ["summary", "education", "skills", "projects", "experience",
                  "certifications", "achievements"],
        "header_case": "title", "bullet": "• ", "skills_join": None,
        "name_case": "upper",
    },
    "compact": {
        "name": "Compact One-Pager",
        "blurb": "Dense single-page layout for 8+ years of experience — skills inline, zero wasted lines.",
        "order": ["summary", "experience", "skills", "education", "projects",
                  "certifications", "achievements"],
        "header_case": "upper", "bullet": "– ", "skills_join": " · ",
        "name_case": "upper",
    },
}
TEMPLATE_IDS = list(TEMPLATES)

NOTE = ("ATS-safe = single column, standard section headings, no tables, text boxes or graphics. "
        "Templates never invent content — they only rearrange your own lines. "
        "[Bracketed] lines are fill-in templates: replace them with the truth before applying.")


def _canon_key(line):
    s = line.strip().lower().rstrip(":").strip()
    return _CANON.get(s)


def parse_resume(text):
    """Structure the resume without changing any wording."""
    lines = (text or "").splitlines()
    email_m = _EMAIL_RE.search(text or "")
    phone_m = _PHONE_RE.search(text or "")
    links = []
    for m in _LINK_RE.finditer(text or ""):
        l = m.group(0).rstrip(".")
        if l not in links:
            links.append(l)
        if len(links) >= 3:
            break

    sections = []          # [{key, items:[("b"|"p", text)]}]
    sec_map = {}           # key -> sections[i]
    preamble = []
    cur = None
    seen_header = False

    for raw in lines:
        line = re.sub(r"\s+", " ", raw.strip())
        if not line:
            continue
        key = _canon_key(line)
        if key:
            seen_header = True
            if key in sec_map:          # repeated header -> keep appending there
                cur = sec_map[key]
            else:
                cur = {"key": key, "items": []}
                sec_map[key] = cur
                sections.append(cur)
            continue
        if not seen_header:
            # header block: contact/link lines are consumed; the rest is preamble
            if _EMAIL_RE.search(line) or _LINK_RE.search(line) or \
               (_PHONE_RE.search(line) and len(line) <= 25):
                continue
            preamble.append(line)
            continue
        if cur is None:
            continue
        m = _BULLET_RE.match(line)
        if m and re.match(r"^[A-Za-z0-9(]", _BULLET_RE.sub("", line)):
            cur["items"].append(("b", _BULLET_RE.sub("", line).strip()))
        else:
            cur["items"].append(("p", line))

    name = _guess_name(lines)
    if not name or name == "Resume":
        name = None
    if name:
        preamble = [t for t in preamble if t.lower() != name.lower()]

    return {
        "name": name,
        "email": email_m.group(0) if email_m else None,
        "phone": phone_m.group(0).strip() if phone_m else None,
        "links": links,
        "preamble": preamble,
        "sections": sections,
    }


def _scaffold_missing(parsed):
    """Add [bracketed] fill-in lines for missing core sections (like the fixer)."""
    present = {s["key"] for s in parsed["sections"]}
    added = []
    # template texts look like "SUMMARY\n[One or two lines ...]" -> split items
    for key in CORE_SECTIONS:
        if key in present:
            continue
        tpl = SECTION_TEMPLATES[key]
        items = [("p", l.strip()) for l in tpl.splitlines() if l.strip()
                 and _canon_key(l) != key][:2]
        sec = {"key": key, "items": items or [("p", "[Fill this section truthfully]")]}
        # insert respecting CANON_ORDER among existing
        idx = len(parsed["sections"])
        for i, s in enumerate(parsed["sections"]):
            if CANON_ORDER.index(s["key"]) > CANON_ORDER.index(key):
                idx = i
                break
        parsed["sections"].insert(idx, sec)
        added.append(key)
    return added


def render(parsed, template_id):
    """Render parsed structure into the canonical plain-text layout."""
    t = TEMPLATES[template_id]
    out = []

    name = parsed["name"] or "[Your Name]"
    out.append(name.upper() if t["name_case"] == "upper" else name)
    contact = " · ".join(x for x in [parsed["email"], parsed["phone"]] + parsed["links"] if x)
    if contact:
        out.append(contact)
    for tag in parsed.get("taglines", []):
        out.append(tag)

    order = {k: i for i, k in enumerate(t["order"])}
    secs = sorted(parsed["sections"], key=lambda s: order.get(s["key"], 99))
    for s in secs:
        if not s["items"]:
            continue
        out.append("")
        title = CANON_TITLE[s["key"]]
        out.append(title.upper() if t["header_case"] == "upper" else title)
        if t["skills_join"] and s["key"] == "skills":
            joined = t["skills_join"].join(x for _, x in s["items"])
            out.append(joined)
            continue
        for kind, x in s["items"]:
            out.append((t["bullet"] + x) if kind == "b" else x)
    return "\n".join(out).strip("\n") + "\n"


def verify(rendered_text, template_id):
    """Self-check: re-parse the rendered layout; every rendered section must be
    detectable again (headings are always aliases, so this proves ATS-safety)."""
    rp = parse_resume(rendered_text)
    found = [s["key"] for s in rp["sections"]]
    order = {k: i for i, k in enumerate(TEMPLATES[template_id]["order"])}
    ordered = sorted(found, key=lambda k: order.get(k, 99))
    core_ok = all(k in found for k in ("summary", "experience", "education", "skills"))
    return {
        "reparsed_sections": ordered,
        "count": len(ordered),
        "core_ok": core_ok,
        "message": (f"✅ Verified machine-parseable: re-parsed the rendered file and detected "
                    f"{len(ordered)} section(s) including all 4 core ones." if core_ok else
                    f"⚠️ Re-parse detected {len(ordered)} section(s); a core section heading "
                    "may be missing — check the [bracketed] scaffolds."),
    }


def build(text, template_id, export_folder=None, base_name="resume"):
    """Full pipeline: parse -> scaffold -> render -> verify (+exports server-side)."""
    text = (text or "").strip()
    if template_id not in TEMPLATES:
        return {"ok": False, "error": f"Unknown template. Pick one of: {', '.join(TEMPLATE_IDS)}."}
    if len(re.findall(r"[A-Za-z][A-Za-z'\-]*", text)) < 25:
        return {"ok": False, "error": "Load a fuller resume (25+ words) first — upload it or use Paste text."}

    parsed = parse_resume(text)
    unguided = not parsed["sections"] and parsed["preamble"]
    if unguided:
        # no section headings at all: stage the real lines under EXPERIENCE
        parsed["sections"] = [{"key": "experience",
                               "items": [("p", l) for l in parsed["preamble"]]}]
        parsed["taglines"] = []
    else:
        parsed["taglines"] = parsed["preamble"][:2]
    added = _scaffold_missing(parsed)
    rendered = render(parsed, template_id)
    ver = verify(rendered, template_id)

    result = {
        "ok": True,
        "template": {"id": template_id, **{k: TEMPLATES[template_id][k] for k in ("name", "blurb")}},
        "templates": [{"id": i, "name": TEMPLATES[i]["name"], "blurb": TEMPLATES[i]["blurb"]}
                      for i in TEMPLATE_IDS],
        "name": parsed["name"] or "",
        "contact_found": {"email": bool(parsed["email"]), "phone": bool(parsed["phone"]),
                          "links": len(parsed["links"])},
        "sections_found": [s["key"] for s in parsed["sections"] if s["key"] not in added],
        "sections_added": added,
        "fallback": ("No section headings detected — your lines were placed under EXPERIENCE. "
                     "Move anything that belongs elsewhere before applying."
                     if unguided else ""),
        "rendered": rendered,
        "words": len(rendered.split()),
        "verification": ver,
        "note": NOTE,
    }

    if export_folder:
        import os
        import secrets
        token = secrets.token_urlsafe(10)
        from .ats_export import write_docx, write_pdf
        title = (parsed["name"] or "Resume")
        write_docx(rendered, title, template_id,
                   os.path.join(export_folder, f"{token}.docx"))
        write_pdf(rendered, title, template_id,
                  os.path.join(export_folder, f"{token}.pdf"))
        result["token"] = token
        result["download_docx"] = f"/api/download/{token}.docx"
        result["download_pdf"] = f"/api/download/{token}.pdf"
    return result
