"""Job Description Match & Tailoring engine.

match(resume_text, jd_text) -> match score /100 with a fully explainable
breakdown (skill coverage, keyword coverage, field alignment, seniority),
matched/missing skill lists, and honest tailoring suggestions — it suggests
weaving in keywords for skills you plausibly have and flags "add only if
true" bullets for gaps. Deterministic, so the JS port is numerically identical.
"""
import re

from .career_match import extract_skills, match_fields
from .resume_fixer import TECH_CASING

_ACRONYMS = {"sql": "SQL", "api": "API", "rest": "REST", "html": "HTML", "css": "CSS",
             "aws": "AWS", "gcp": "GCP", "nlp": "NLP", "llm": "LLM", "ci/cd": "CI/CD",
             "it": "IT", "ui": "UI", "ux": "UX", "seo": "SEO", "crm": "CRM", "hr": "HR"}


def _pretty(skill):
    if skill in TECH_CASING:
        return TECH_CASING[skill]
    if skill in _ACRONYMS:
        return _ACRONYMS[skill]
    return skill.title()


def _phrase_count(text_low, phrase):
    return len(re.findall(r"(?<![a-z])" + re.escape(phrase) + r"(?![a-z])", text_low))

_WORD = re.compile(r"[A-Za-z][A-Za-z'\-]*")
_YEARS = re.compile(r"(\d+)\s*\+?\s*(?:years?|yrs?)", re.I)

_STOP = frozenset((
    "about", "above", "across", "after", "again", "against", "along", "also",
    "and", "another", "any", "are", "around", "because", "been", "before",
    "being", "below", "between", "both", "but", "can", "cannot", "could",
    "day", "did", "does", "doing", "don", "down", "during", "each", "either",
    "etc", "every", "few", "for", "from", "further", "had", "has", "have",
    "having", "her", "here", "hers", "him", "his", "how", "however", "into",
    "its", "itself", "just", "like", "more", "most", "much", "must", "nor",
    "not", "now", "off", "once", "only", "other", "our", "ours", "out",
    "over", "own", "per", "plus", "same", "she", "should", "some", "such",
    "than", "that", "the", "their", "them", "then", "there", "these", "they",
    "this", "those", "through", "too", "under", "until", "upon", "very",
    "was", "were", "what", "when", "where", "which", "while", "who", "whom",
    "why", "will", "with", "within", "without", "would", "you", "your",
    "years", "year", "role", "team", "work", "working", "ability", "strong",
    "join", "help", "looking", "seek", "seeking", "required", "requirements",
    "responsibilities", "candidate", "ideal", "opportunity", "company",
    "business", "good", "great", "new", "well", "make", "made", "take",
    "part", "time", "ever", "include", "including", "related", "relevant",
    "knowledge", "understanding", "familiarity", "familiar", "bonus",
    "essential", "preferred", "needed", "various", "using", "used", "use",
    "experience", "experienced", "services", "service", "development",
))


def _tokens(text):
    return [w.lower() for w in _WORD.findall(text or "")]


def _content_terms(text, n=12, exclude=()):
    """Most frequent meaningful words (>4 chars, not stopwords/skills)."""
    freq = {}
    excl = set(exclude)
    for w in _tokens(text):
        if len(w) > 4 and w not in _STOP and w not in excl:
            freq[w] = freq.get(w, 0) + 1
    ranked = sorted(freq.items(), key=lambda kv: (-kv[1], kv[0]))
    return [w for w, _ in ranked[:n]]


def _years_required(jd_text):
    years = [int(y) for y in _YEARS.findall(jd_text or "")]
    return max(years) if years else None


def analyze_jd(jd_text):
    words = _tokens(jd_text)
    if len(words) < 25:
        return {"ok": False,
                "error": "Paste the full job description (25+ words) — the more complete it is, "
                         "the sharper the match."}
    skills = sorted(extract_skills(jd_text))
    terms = _content_terms(jd_text, 12, exclude=skills)
    fields = match_fields(jd_text, top_n=1).get("top_fields", [])
    return {"ok": True, "jd_skills": skills,
            "jd_terms": terms,
            "seniority_years": _years_required(jd_text),
            "field": fields[0]["field"] if fields else None,
            "jd_words": len(words)}


def _resume_years(resume_text):
    years = [int(y) for y in _YEARS.findall(resume_text or "")]
    return max(years) if years else 0


def match(resume_text, jd_text):
    """Full JD-match analysis + honest tailoring plan."""
    if len(_tokens(resume_text)) < 30:
        return {"ok": False,
                "error": "Resume text too short to match — load your resume first (30+ words)."}
    ja = analyze_jd(jd_text)
    if not ja.get("ok"):
        return ja

    rskills = sorted(extract_skills(resume_text))
    jskills = ja["jd_skills"]
    jd_low = (jd_text or "").lower()
    res_low = (resume_text or "").lower()

    matched = sorted((s for s in jskills if s in rskills),
                     key=lambda s: (-_phrase_count(jd_low, s), s))  # JD-relevance order
    # gaps ranked by how often the JD mentions them
    missing = sorted((s for s in jskills if s not in rskills),
                     key=lambda s: (-_phrase_count(jd_low, s), s))
    coverage = len(matched) / len(jskills) if jskills else None

    terms = ja["jd_terms"]
    terms_hit = [t for t in terms if re.search(r"(?<![a-z])" + re.escape(t) + r"(?![a-z])", res_low)]
    terms_miss = [t for t in terms if t not in terms_hit]
    term_cov = len(terms_hit) / len(terms) if terms else None

    rfields = match_fields(resume_text, top_n=1).get("top_fields", [])
    rfield = rfields[0]["field"] if rfields else None
    jfield = ja["field"] or rfield or "Software Engineering"
    if not ja["field"] or not rfield:
        field_align = 0.5
    elif ja["field"] == rfield:
        field_align = 1.0
    else:
        field_align = 0.4

    req_years = ja["seniority_years"]
    have_years = _resume_years(resume_text)
    if req_years is None:
        seniority = 1.0
        seniority_note = "No explicit years requirement detected."
    elif have_years >= req_years:
        seniority = 1.0
        seniority_note = f"JD asks {req_years}+ years — your resume indicates {have_years}. ✔"
    else:
        seniority = round(max(0.2, have_years / req_years), 3) if req_years else 1.0
        seniority_note = (f"JD asks {req_years}+ years — your resume shows ~{have_years}. "
                          "Make projects/internships count visibly.")

    if coverage is not None:
        score = 100 * (0.55 * coverage + 0.20 * (term_cov or 0)
                       + 0.15 * field_align + 0.10 * seniority)
    else:
        score = 100 * (0.65 * (term_cov or 0) + 0.25 * field_align + 0.10 * seniority)
    score = round(score)

    if score >= 78:
        band, color = "Strong match — apply now", "quality"
    elif score >= 58:
        band, color = "Competitive — tailor & apply", "good"
    elif score >= 38:
        band, color = "Stretch — close the key gaps", "warn"
    else:
        band, color = "Bridge the gap first", "risk"

    parts = {"skill_coverage": round(coverage, 3) if coverage is not None else None,
             "keyword_coverage": round(term_cov, 3) if term_cov is not None else None,
             "field_alignment": field_align, "seniority": seniority}

    # ---- honest tailoring plan ------------------------------------------
    top_matched = [_pretty(s) for s in matched[:4]]
    head_terms = terms[:2] if len(terms) >= 2 else terms + ["real projects"]
    summary = (
        f"{jfield} professional skilled in "
        + (", ".join(top_matched[:-1]) + (" and " if len(top_matched) > 1 else "")
           + top_matched[-1] if top_matched else "my core stack")
        + f", focused on {head_terms[0]}"
        + (f" and {head_terms[1]}" if head_terms[1:] else "")
        + ". Ready to deliver from week one."
    )
    weave = []
    for sk in matched[:3]:
        weave.append({"skill": _pretty(sk), "kind": "strengthen",
                      "tip": f"Move “{_pretty(sk)}” from your skills list into a top bullet — with a metric "
                             f"(“Used {_pretty(sk)} to cut X by N%”). JDs reward proof, not claims."})
    for sk in missing[:6]:
        weave.append({"skill": _pretty(sk), "kind": "add-if-true",
                      "tip": f"Add a bullet proving “{_pretty(sk)}” ONLY if you can defend it in the "
                             f"interview — e.g. “Built/used {_pretty(sk)} to do X”. Never claim skills you lack."})

    return {"ok": True, "score": score, "band": band, "color": color,
            "parts": parts, "weights": {"skill_coverage": 0.55, "keyword_coverage": 0.20,
                                        "field_alignment": 0.15, "seniority": 0.10}
                            if coverage is not None else
                            {"keyword_coverage": 0.65, "field_alignment": 0.25, "seniority": 0.10},
            "matched_skills": matched, "missing_skills": missing,
            "jd_field": jfield, "resume_field": rfield,
            "keywords_hit": terms_hit, "keywords_missing": terms_miss,
            "seniority_note": seniority_note,
            "years": {"required": req_years, "resume": have_years},
            "tailor": {"summary_suggestion": summary, "weave": weave,
                       "honesty_note": ("Matching ≠ faking. These edits surface the relevant truth "
                                        "about you and translate your real experience into this job's "
                                        "language — never add skills you can't demonstrate.")}}
