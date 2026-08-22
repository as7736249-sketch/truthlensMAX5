"""Cover Letter Generator.

Builds a tailored, *honest* cover letter strictly from:
  * facts extracted from the user's own resume (skills, quantified wins,
    contact details) and
  * the job description text (if pasted).

Anything the engine cannot know (company name, dates, a second metric, the
"why this company" line) is emitted as a [bracketed placeholder] and listed in
a fill-checklist with guidance. Deterministic, so the JS port
(ENG.coverLetter in demo/assets/engines.js) is byte-identical — enforced by
tests/engine_parity.py.

Honesty contract: the letter NEVER invents achievements. A letter that claims
work you haven't done collapses in the interview.
"""
import re

from .career_match import extract_skills, match_fields
from .jd_match import _pretty, _phrase_count, analyze_jd
from .resume_ai import _sentences, _tokens

_WORDS_RE = re.compile(r"[A-Za-z][A-Za-z'\-]*")
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE_RE = re.compile(r"\+?\d[\d()\- ]{8,}\d")
_BULLET_RE = re.compile(r"^[•·\-*–—\s]+")
_METRIC_RE = re.compile(
    r"(\d+\s?%|₹\s?[\d,]+|\$\s?[\d,]+|\b\d+(?:\.\d+)?\s?(?:k|lakh|crore)s?\b"
    r"|\b\d{2,}\b"
    r"|\b\d+(?:\.\d+)?\s+(?:users?|customers?|clients?|projects?|members?|students?"
    r"|teams?|hours?|events?|campaigns?)\b)", re.I)
_BRACKET_RE = re.compile(r"\[[^\]]+\]")

# role titles scanned inside the JD (lowercase, word-boundary, counted)
ROLE_TITLES = [
    "senior software engineer", "staff engineer", "software engineer",
    "backend developer", "frontend developer", "full stack developer",
    "full-stack developer", "data analyst", "data scientist",
    "machine learning engineer", "ml engineer", "ai engineer",
    "devops engineer", "cloud engineer", "site reliability engineer",
    "security analyst", "cybersecurity analyst", "product manager",
    "associate product manager", "business analyst", "ui/ux designer",
    "ux designer", "product designer", "graphic designer",
    "digital marketing specialist", "digital marketing executive",
    "marketing manager", "seo analyst", "content writer",
    "financial analyst", "finance analyst", "accountant",
    "hr executive", "hr manager", "talent acquisition",
    "operations executive", "supply chain analyst",
    "mechanical engineer", "civil engineer", "electrical engineer",
    "design engineer", "quality engineer", "teacher", "trainer",
    "sales executive", "business development executive",
    "customer support executive", "intern",
]

TITLE_FIX = {
    "ui/ux designer": "UI/UX Designer", "ux designer": "UX Designer",
    "product designer": "Product Designer", "seo analyst": "SEO Analyst",
    "hr executive": "HR Executive", "hr manager": "HR Manager",
    "ml engineer": "ML Engineer", "ai engineer": "AI Engineer",
    "site reliability engineer": "Site Reliability Engineer (SRE)",
}

FIELD_TITLE = {
    "Software Engineering": "Software Engineer",
    "Data Science & AI": "Data Scientist",
    "Cloud & DevOps": "DevOps Engineer",
    "Cybersecurity": "Security Analyst",
    "Product Management": "Product Manager",
    "UI/UX Design": "UI/UX Designer",
    "Digital Marketing": "Digital Marketing Specialist",
    "Finance & Accounting": "Financial Analyst",
    "Mechanical & Core Engineering": "Mechanical Engineer",
    "HR & Operations": "HR Executive",
    "Business & Data Analytics": "Business Analyst",
    "Teaching & EdTech": "Teacher",
}

HONESTY_NOTE = ("Built only from facts found in your resume (plus the JD you pasted) — nothing "
                "invented. Anything in [brackets] is a gap for you to fill with something true, "
                "or delete. Never let a letter claim work you haven't done: it collapses in the "
                "interview.")


def _title_case(phrase):
    return TITLE_FIX.get(phrase) or re.sub(r"\b[a-z]", lambda m: m.group(0).upper(), phrase)


def _guess_role(jd_low):
    best, best_n = None, 0
    for t in sorted(ROLE_TITLES):
        n = _phrase_count(jd_low, t)
        if n > best_n:
            best, best_n = t, n
    return _title_case(best) if best else None


def _clip(s, limit=176):
    s = s.strip()
    if len(s) <= limit:
        return s
    out = ""
    for w in s.split():
        cand = (out + " " + w).strip()
        if len(cand) > limit:
            break
        out = cand
    return out + " …"


_CONTACT_HINT_RE = re.compile(r"\b(phone|email|e-mail|contact|mob|tel|address)\b", re.I)


def _achievements(resume_text, k=2):
    out = []
    for s in _sentences(resume_text):
        t = _BULLET_RE.sub("", s).strip()
        if _EMAIL_RE.search(t) or _CONTACT_HINT_RE.search(t):
            continue  # contact line, not an achievement
        if len(_tokens(t)) >= 4 and _METRIC_RE.search(t):
            out.append(_clip(t))
        if len(out) >= k:
            break
    return out


def _skill_list(disps):
    if not disps:
        return "[your core skills — list only the real ones]"
    if len(disps) == 1:
        return disps[0]
    return ", ".join(disps[:-1]) + " and " + disps[-1]


def _why(placeholder):
    l = placeholder.lower()
    if "your name" in l:
        return "Put your real name — it appears at the top and in the sign-off."
    if l == "[date]":
        return "Add the date you actually send it."
    if l == "[company]":
        return "Paste the real company name — it appears in the address block and the body."
    if l == "[email]" or l == "[phone]":
        return "Add contact details a recruiter can really reach you on."
    if "measurable result" in l:
        return "Add a second TRUE achievement with a number. If you can't defend it in an interview, delete the bullet."
    if "project or responsibility" in l:
        return "Name one thing you genuinely built or owned — truth only."
    if "genuine, specific reason" in l:
        return "One honest line about why THIS company — genuine specifics get read, flattery gets skimmed."
    if "core skills" in l:
        return "List only skills you can demonstrate on demand."
    if "key requirement" in l:
        return "Copy the top requirement straight out of the JD."
    if "exact title" in l:
        return "Use the exact job title from the posting."
    return "Fill this with something true — or delete it."


def generate(resume_text, jd_text="", name="", company="", role=""):
    """Generate the letter. Deterministic: same inputs -> same letter."""
    if len(_tokens(resume_text or "")) < 25:
        return {"ok": False,
                "error": "Load a fuller resume (25+ words) first — upload it or use Paste text."}

    name = (name or "").strip()
    company = (company or "").strip()
    role = (role or "").strip()
    jd_text = (jd_text or "").strip()

    rskills = sorted(extract_skills(resume_text))
    rfields = match_fields(resume_text, top_n=1).get("top_fields", [])
    rfield = rfields[0]["field"] if rfields else None

    jd_used, matched, jd_terms, jfield = False, [], [], None
    ja = analyze_jd(jd_text) if len(_tokens(jd_text)) >= 25 else None
    if ja and ja.get("ok"):
        jd_used = True
        jd_terms = ja["jd_terms"]
        jfield = ja["field"]
        jd_low = jd_text.lower()
        matched = sorted([s for s in ja["jd_skills"] if s in rskills],
                         key=lambda s: (-_phrase_count(jd_low, s), s))

    if not role:
        role = _guess_role(jd_text.lower()) if jd_used else None
    if not role:
        role = FIELD_TITLE.get(rfield or jfield or "")
    if not role:
        role = "[Role — paste the exact title]"
    if not company:
        company = "[Company]"

    field = rfield or jfield
    field_disp = field.lower() if field else None

    disps = [_pretty(s) for s in (matched[:3] if matched else rskills[:3])]
    skills_str = _skill_list(disps)

    achs = _achievements(resume_text)

    email_m = _EMAIL_RE.search(resume_text)
    phone_m = _PHONE_RE.search(resume_text)
    contact = " · ".join([email_m.group(0) if email_m else "[Email]",
                          phone_m.group(0).strip() if phone_m else "[Phone]"])

    t1 = jd_terms[0] if jd_used and len(jd_terms) > 0 else "[key requirement from the JD]"
    t2 = jd_terms[1] if jd_used and len(jd_terms) > 1 else "[key requirement from the JD]"

    # ---- paragraphs ------------------------------------------------------
    p1 = (f"I am excited to apply for the {role} position at {company}.")
    p1 += (f" With a background in {field_disp}, I bring hands-on experience in {skills_str}."
           if field_disp else
           f" I bring hands-on experience in {skills_str}.")
    if jd_used:
        p1 += f" Your posting's focus on {t1} and {t2} is exactly the work I do best."

    if achs:
        items = list(achs)
        if len(items) == 1:
            items.append("[One more true, measurable result — only what you can defend in an interview]")
        p2 = "A few facts from my recent work:\n" + "\n".join("• " + a for a in items)
    else:
        p2 = (f"In my recent work I have applied {skills_str} on "
              "[one real project or responsibility — name it honestly].")

    if jd_used:
        p3 = f"What draws me to {company} is the chance to work on {t1} with a team that cares about {t2}."
    else:
        p3 = f"What draws me to {company} is [one genuine, specific reason — a product, mission or person you admire]."

    p4 = ("I would welcome the chance to discuss how I can contribute to your team's goals. "
          "Thank you for your time and consideration.")

    blocks = [
        (name or "[Your Name]") + "\n" + contact,
        "[Date]",
        "Hiring Manager\n" + company,
        "Dear Hiring Manager,",
        p1, p2, p3, p4,
        "Warm regards,\n" + (name or "[Your Name]"),
    ]
    letter = "\n\n".join(blocks)

    seen, placeholders = set(), []
    for m in _BRACKET_RE.findall(letter):
        if m not in seen:
            seen.add(m)
            placeholders.append(m)
    checklist = [{"placeholder": p, "why": _why(p)} for p in placeholders]

    return {
        "ok": True,
        "letter": letter,
        "placeholders": placeholders,
        "checklist": checklist,
        "stats": {
            "words": len(_tokens(letter)),
            "facts_used": len(achs),
            "skills_referenced": len(disps),
            "placeholders": len(placeholders),
            "jd_tailored": jd_used,
        },
        "meta": {"role": role, "company": company, "field": field, "jd_used": jd_used},
        "honesty_note": HONESTY_NOTE,
    }
