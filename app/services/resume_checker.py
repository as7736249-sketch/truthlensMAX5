"""Resume Quality Checker.

Scores a resume out of 100 across five categories:
  Contact (25) · Structure & Sections (25) · Language & Mechanics (25)
  Impact & Style (15) · ATS Compatibility (10)

Every deduction is returned as an issue with a human-readable suggestion so the
Fixer module (and the user) knows exactly what to repair.
"""
import re

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"(\+?\d[\d\s().-]{7,}\d)")
LINK_RE = re.compile(r"(linkedin\.com|github\.com|portfolio|behance\.net|"
                     r"dribbble\.com|kaggle\.com)", re.I)

SECTION_ALIASES = {
    "summary": ["summary", "objective", "profile", "about me"],
    "experience": ["experience", "work experience", "employment history",
                   "work history", "professional experience", "internship"],
    "education": ["education", "academic", "qualification"],
    "skills": ["skills", "technical skills", "core competencies", "technologies"],
    "projects": ["projects", "personal projects", "academic projects"],
    "certifications": ["certifications", "certificates", "courses", "licenses"],
}

WEAK_OPENERS = [
    ("responsible for", "Spearheaded"),
    ("duties included", "Delivered"),
    ("worked on", "Engineered"),
    ("helped with", "Contributed to"),
    ("assisted with", "Supported"),
    ("in charge of", "Led"),
    ("tasked with", "Owned"),
    ("participated in", "Contributed to"),
    ("was involved in", "Drove"),
]

BUZZWORDS = ["team player", "hard worker", "hardworking", "go-getter",
             "synergy", "think outside the box", "detail-oriented",
             "self-starter", "people person", "dynamic individual",
             "fast learner", "results-driven", "go above and beyond"]

COMMON_TYPOS = {
    "recieve": "receive", "recieved": "received", "acheive": "achieve",
    "acheived": "achieved", "managment": "management", "mangement": "management",
    "experiance": "experience", "expereince": "experience", "enviroment": "environment",
    "responsability": "responsibility", "responsibilites": "responsibilities",
    "developement": "development", "devlopment": "development", "maintainance": "maintenance",
    "occured": "occurred", "seperate": "separate", "definately": "definitely",
    "accomodate": "accommodate", "begining": "beginning", "beleive": "believe",
    "calender": "calendar", "collegue": "colleague", "comming": "coming",
    "commited": "committed", "comittee": "committee", "completly": "completely",
    "concious": "conscious", "curriculam": "curriculum", "existance": "existence",
    "finaly": "finally", "goverment": "government", "grammer": "grammar",
    "greatful": "grateful", "independant": "independent", "knowlege": "knowledge",
    "liason": "liaison", "millenium": "millennium", "neccessary": "necessary",
    "noticable": "noticeable", "occassion": "occasion", "posession": "possession",
    "prefered": "preferred", "publically": "publicly", "recomend": "recommend",
    "refering": "referring", "remeber": "remember", "sucessful": "successful",
    "sucess": "success", "techincal": "technical", "tendancy": "tendency",
    "tommorrow": "tomorrow", "truely": "truly", "untill": "until",
    "wierd": "weird", "writting": "writing", "analize": "analyze",
    "buisness": "business", "carreer": "career", "collabration": "collaboration",
    "desgin": "design", "devolped": "developed", "engenieer": "engineer",
    "enginering": "engineering", "fucntion": "function", "implmented": "implemented",
    "langauge": "language", "manged": "managed", "paralell": "parallel",
    "perfomance": "performance", "porgramming": "programming", "preformance": "performance",
    "proffessional": "professional", "progamming": "programming", "projetcs": "projects",
    "relevent": "relevant", "reponsibilities": "responsibilities", "ressource": "resource",
    "skils": "skills", "sofware": "software", "soltuion": "solution",
    "strenths": "strengths", "teh": "the", "univeristy": "university",
}

ACTION_VERBS = {"led", "built", "developed", "designed", "launched", "created",
                "improved", "reduced", "increased", "managed", "engineered",
                "delivered", "automated", "optimized", "implemented", "spearheaded",
                "drove", "achieved", "orchestrated", "streamlined", "architected",
                "mentored", "initiated", "negotiated", "resolved", "scaled"}

DATE_PATTERNS = [
    re.compile(r"\b\d{1,2}/\d{4}\b"),                       # 03/2023
    re.compile(r"\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}", re.I),
    re.compile(r"\b\d{4}\s*[-–]\s*(\d{4}|present|current)", re.I),
]


def _sentences(text):
    out = []
    for line in text.splitlines():
        line = re.sub(r"\s+", " ", line.strip())
        if line:
            out.extend(p.strip() for p in re.split(r"(?<=[.!?])\s+", line)
                       if len(p.strip()) > 3)
    return out


def _bullet_lines(text):
    lines = [l.strip() for l in text.splitlines()]
    bullets = [l for l in lines
               if re.match(r"^[•\-\*▪◦o►»]+\s", l) or l.startswith(("– ", "— "))]
    if not bullets:  # many PDFs lose the bullet glyph; use action-y lines
        bullets = [l for l in lines
                   if 4 < len(l.split()) <= 40
                   and l.split()[0].strip(",.").lower() in ACTION_VERBS | WEAK_SET]
    return bullets


WEAK_SET = {w for w, _ in WEAK_OPENERS} | {"responsible", "worked", "helped",
                                           "duties", "assisted", "tasked"}


def check(text, meta=None):
    meta = meta or {}
    issues = []
    words = text.split()
    n_words = len(words)
    if n_words < 50:
        return {"ok": False, "error": "Too little text to evaluate (under 50 words)."}

    lower = text.lower()
    sentences = _sentences(text)
    bullets = _bullet_lines(text)

    def add(sev, cat, msg, sugg, excerpt=None, deduct=0):
        issues.append({"severity": sev, "category": cat, "message": msg,
                       "suggestion": sugg, "excerpt": excerpt, "deduct": deduct})

    # ------------------------------------------------------------- CONTACT
    contact_score = 25
    if not EMAIL_RE.search(text):
        add("high", "Contact", "No email address detected.",
            "Add a professional email (firstname.lastname@…) near the top.", deduct=9)
    elif re.search(r"@(gmail|yahoo|hotmail|outlook)\.", lower) and \
            re.search(r"(\d{4,}|cool|cute|rock|dude|babe|angel|love)", lower.split("@")[0][-40:]):
        add("low", "Contact", "Email handle may read as unprofessional.",
            "Consider a simple name-based email address.", deduct=2)
    if not PHONE_RE.search(text):
        add("high", "Contact", "No phone number detected.",
            "Add a phone number with country code.", deduct=7)
    if not LINK_RE.search(text):
        add("medium", "Contact", "No LinkedIn / portfolio / GitHub link found.",
            "Recruiters expect at least a LinkedIn URL in the header.", deduct=4)
    contact_score = max(0, 25 - sum(i["deduct"] for i in issues if i["category"] == "Contact"))

    # ------------------------------------------------------------ SECTIONS
    found = {sec: any(re.search(rf"\b{re.escape(a)}\b", lower) for a in aliases)
             for sec, aliases in SECTION_ALIASES.items()}
    required = ["summary", "experience", "education", "skills"]
    sec_deduct = 0
    for sec in required:
        if not found[sec]:
            w = 6 if sec in ("experience", "skills") else 5
            add("high", "Structure", f"Missing section: “{sec.title()}”.",
                f"Add a clearly-labelled {sec.title()} heading — ATS parsers look for it.",
                deduct=w)
    if not found["experience"] and not found["projects"]:
        add("medium", "Structure", "Neither Experience nor Projects section found.",
            "Freshers should include Projects; professionals need Experience.", deduct=4)
    structure_score = max(0, 25 - sum(i["deduct"] for i in issues if i["category"] == "Structure"))

    # ------------------------------------------------- LANGUAGE & MECHANICS
    for typo, fix in COMMON_TYPOS.items():
        hits = len(re.findall(rf"\b{typo}\b", lower))
        for _ in range(min(hits, 2)):
            add("high", "Language", f"Spelling: “{typo}” should be “{fix}”.",
                f"Correct to “{fix}”.", excerpt=typo, deduct=3)

    repeated = re.findall(r"\b([A-Za-z]{3,})\s+\1\b", lower)
    for w in set(repeated):
        add("medium", "Language", f"Repeated word: “{w} {w}”.",
            "Remove the duplicate word.", excerpt=f"{w} {w}", deduct=3)

    if "  " in text or "\t" in text:
        add("low", "Language", "Double spaces or tabs found.",
            "Normalize whitespace — some ATS parsers strip layout unpredictably.",
            deduct=2)

    lower_starts = [s for s in sentences if s[:1].islower() and len(s.split()) > 4]
    for s in lower_starts[:2]:
        add("medium", "Language", "Sentence starts with a lowercase letter.",
            "Capitalize sentence beginnings.", excerpt=s[:60], deduct=2)

    long_sents = [s for s in sentences if len(s.split()) > 38]
    for s in long_sents[:2]:
        add("medium", "Language", f"Run-on sentence ({len(s.split())} words).",
            "Split into two shorter sentences for readability.", excerpt=s[:70], deduct=2)
    lang_row = [i for i in issues if i["category"] == "Language"]
    lang_deduct = min(25, sum(i["deduct"] for i in lang_row))
    # cap individual sub-pools so one typo-heavy doc doesn't zero the category
    language_score = max(0, 25 - lang_deduct)

    # ------------------------------------------------------- IMPACT & STYLE
    first_person = len(re.findall(r"\b(I|me|my|mine|myself)\b", text))
    if first_person > 3:
        add("medium", "Impact", f"First-person pronouns used {first_person} times.",
            "Resumes read stronger without 'I / my' — lead with action verbs.", deduct=4)

    weak_hits = []
    for phrase, strong in WEAK_OPENERS:
        for m in re.finditer(rf"(^|[\n•\-\*])\s*{re.escape(phrase)}", lower):
            weak_hits.append((phrase, strong))
    for phrase, strong in weak_hits[:6]:
        add("medium", "Impact", f"Weak bullet opener: “{phrase.title()} …”.",
            f"Start with a strong verb like “{strong}” and add a measurable outcome.",
            deduct=2)

    buzz_hits = [b for b in BUZZWORDS if re.search(rf"\b{re.escape(b)}\b", lower)]
    if len(buzz_hits) >= 2:
        add("low", "Impact", "Buzzword clichés found: " + ", ".join(buzz_hits[:4]) + ".",
            "Replace adjectives with evidence (numbers, outcomes).", deduct=3)

    if bullets:
        quantified = sum(1 for b in bullets if re.search(r"\d", b))
        q_pct = round(100 * quantified / len(bullets))
        if q_pct < 20:
            add("high", "Impact",
                f"Only {q_pct}% of bullet points contain a number or metric.",
                "Quantify impact: %, time saved, revenue, users, scale.", deduct=8)
    else:
        q_pct = 0
        add("medium", "Impact", "No clear bullet points detected.",
            "Use • bullets under each role/project — walls of text lose recruiters.",
            deduct=6)

    if not any(v in lower for v in ACTION_VERBS):
        add("medium", "Impact", "Few strong action verbs detected.",
            "Open bullets with verbs like Led, Built, Automated, Optimized.", deduct=4)

    # date-format consistency
    kinds = {i for i, p in enumerate(DATE_PATTERNS) if p.search(text)}
    if len(kinds) > 1:
        add("low", "Impact", "Inconsistent date formats (e.g. 03/2023 vs Mar 2023).",
            "Pick one format (recommended: “Mar 2023 – Jun 2024”) everywhere.", deduct=2)
    impact_score = max(0, 15 - sum(i["deduct"] for i in issues if i["category"] == "Impact"))

    # ------------------------------------------------------------------ ATS
    if meta.get("tables"):
        add("high", "ATS", f"Document uses {meta['tables']} table(s).",
            "Many ATS parsers scramble tables — use simple single-column layout.",
            deduct=6)
    if meta.get("images"):
        add("medium", "ATS", f"Document embeds {meta['images']} image(s)/shape(s).",
            "Logos/photos/text-boxes are often invisible to ATS parsers.", deduct=4)
    if meta.get("header_footer_text"):
        add("medium", "ATS", "Text found in page header/footer.",
            "Move contact details out of headers/footers into the body.", deduct=4)
    if meta.get("scanned_suspect"):
        add("high", "ATS", "PDF looks like a scanned image (no extractable text layer).",
            "Export a true text-based PDF, not a photo/scan.", deduct=8)
    if n_words < 150:
        add("medium", "ATS", "Resume is very thin (< 150 words).",
            "Flesh out experience, projects and skills with specifics.", deduct=4)
    elif n_words > 1100:
        add("low", "ATS", "Resume may exceed 2 pages.",
            "Trim to the most relevant, recent achievements.", deduct=3)
    ats_score = max(0, 10 - sum(i["deduct"] for i in issues if i["category"] == "ATS"))

    # ---------------------------------------------------------------- total
    categories = {
        "Contact": contact_score, "Structure": structure_score,
        "Language": language_score, "Impact": impact_score, "ATS": ats_score,
    }
    score = max(0, min(100, round(sum(categories.values()))))
    grade = ("A+" if score >= 90 else "A" if score >= 85 else
             "B+" if score >= 78 else "B" if score >= 68 else
             "C" if score >= 55 else "D")

    severity_rank = {"high": 0, "medium": 1, "low": 2}
    issues.sort(key=lambda i: (severity_rank.get(i["severity"], 3), -i["deduct"]))

    return {
        "ok": True,
        "score": score,
        "grade": grade,
        "categories": {
            "Contact": {"score": contact_score, "max": 25},
            "Structure & Sections": {"score": structure_score, "max": 25},
            "Language & Mechanics": {"score": language_score, "max": 25},
            "Impact & Style": {"score": impact_score, "max": 15},
            "ATS Compatibility": {"score": ats_score, "max": 10},
        },
        "issues": issues,
        "sections_found": [s for s, f in found.items() if f],
        "stats": {
            "words": n_words,
            "sentences": len(sentences),
            "bullets": len(bullets),
            "quantified_pct": q_pct,
            "pages_est": max(1, round(n_words / 450)),
        },
    }
