"""Interview Prep engine — question generation and answer scoring.

Two deterministic, explainable functions:
  generate_questions(text, role=None)  -> personalized question set from the
                                          candidate's resume + target role
  score_answer(question, answer, ...) -> 0-100 score with sub-scores, filler
                                          analysis, STAR checklist and feedback
No randomness: for the same resume/role the same questions come out every time,
which keeps the JS port (demo/assets/engines.js) numerically identical.
"""
import re

from .career_match import extract_skills, match_fields

# ------------------------------------------------------------------ banks
BEHAVIORAL = [
    {"q": "Tell me about yourself.",
     "tip": "60–90 seconds: present role → key strength → 1 achievement with a number → why this role.",
     "model": "I'm a {role} with hands-on experience in {skill1} and {skill2}. In my last project, I {achievement}. I'm now looking to bring that to a team like yours where {why}."},
    {"q": "What is your greatest strength, and how has it helped you at work?",
     "tip": "One strength + one concrete story with a measurable outcome.",
     "model": "My greatest strength is turning messy requirements into working systems. For example, with {skill1} I {achievement}, which helped my team ship on time."},
    {"q": "Describe a challenging problem you solved. What was your approach?",
     "tip": "STAR: Situation → Task → Action → Result. Spend most time on Action.",
     "model": "While working with {skill1}, I hit {challenge}. I broke it down, tested options, and chose {approach} — the result was {result}."},
    {"q": "Tell me about a time you failed. What did you learn?",
     "tip": "Pick a real failure, own it, end on the lesson applied later.",
     "model": "Early on, I underestimated {challenge} and missed a deadline. I owned it, communicated early the next time, and I've used {approach} ever since to stay ahead of risk."},
    {"q": "Why should we hire you over other candidates?",
     "tip": "Match 2–3 of your strongest proof points to their exact needs.",
     "model": "You need someone strong in {skill1} and {skill2} who can deliver independently — that's exactly what I did when I {achievement} with a measurable result."},
    {"q": "Where do you see yourself in 3–5 years?",
     "tip": "Show ambition tied to growing *within* their company.",
     "model": "I want to deepen my expertise in {skill1}, take ownership of larger systems, and grow toward mentoring a small team — ideally right here as the team scales."},
]

SITUATIONAL = [
    {"q": "How do you handle tight deadlines and pressure?",
     "tip": "Give a real framework: prioritise, communicate early, cut scope not quality.",
     "model": "I prioritise by impact, communicate risks early, and cut scope — never quality. Under a recent deadline I {achievement} by focusing on the critical path first."},
    {"q": "How would you handle disagreement with a teammate or manager?",
     "tip": "Show you disagree with data and respect, not ego.",
     "model": "I'd first make sure I truly understand their view, then present my case with data. On a past project this turned a disagreement about {skill1} into a better combined solution."},
    {"q": "Why do you want to work at our company specifically?",
     "tip": "Research answer: product, mission, tech stack — not \"it's a big company\".",
     "model": "Your work in this domain and the tech stack ({skill1}-centric) match exactly where I do my best work, and the growth path fits where I'm heading."},
    {"q": "Do you have any questions for us?",
     "tip": "Always say yes — ask about the team's biggest current challenge.",
     "model": "Yes — what does success look like in the first 90 days for this role, and what's the hardest problem the team is working on right now?"},
]

# per-field technical questions; {skill} gets personalized with resume skills
FIELD_QUESTIONS = {
    "Software Engineering": [
        "Explain the difference between {skill} and a related tool you know. When would you pick each?",
        "You list {skill} on your resume — walk me through a real project where you used it in production.",
        "How would you design a URL shortener (data model, APIs, scaling)?",
        "How do you approach debugging a slow API endpoint in production?",
        "What's your process for writing testable, reviewable code?",
        "Explain time complexity: how would you optimize an O(n²) lookup to O(n)?",
    ],
    "Data Science & AI": [
        "Walk me through an ML project you built with {skill} — data, features, model, results.",
        "How do you detect and handle overfitting?",
        "Explain precision vs recall to a non-technical manager. Which matters for fraud detection?",
        "How would you validate that a model is fair across user groups?",
        "A model's accuracy drops in production — how do you investigate?",
        "When is a simple baseline better than a deep model?",
    ],
    "Cloud & DevOps": [
        "Design a highly available web app on {skill}. What breaks first and how do you know?",
        "Explain your CI/CD pipeline experience step by step.",
        "How would you reduce cloud cost by 30% without hurting reliability?",
        "What monitoring and alerting would you set up for a critical service?",
        "Describe an incident you handled end to end.",
        "Docker vs virtual machines — trade-offs you've seen in practice?",
    ],
    "Cybersecurity": [
        "How would you secure a web app that uses {skill} against the OWASP Top 10?",
        "Walk me through how you'd investigate a suspected breach.",
        "Explain the principle of least privilege with an example from your work.",
        "How do you keep up with new vulnerabilities?",
        "What would you check first in a penetration test of a login system?",
        "How do you balance security with developer speed?",
    ],
    "Product Management": [
        "How do you decide what to build next on a roadmap?",
        "Tell me about a product decision you made with data.",
        "How do you handle conflicting stakeholder requests?",
        "Define success metrics for a new feature you're given.",
        "Describe a launch that went wrong and what you changed.",
        "How do you work with engineering on trade-offs?",
    ],
    "UI/UX Design": [
        "Walk me through your design process from brief to handoff.",
        "How do you validate a design before building it?",
        "Talk me through improving the UX of a login flow.",
        "How do you handle feedback that you disagree with?",
        "What makes a design system worth maintaining?",
        "Tell me about a design decision backed by user research.",
    ],
    "Digital Marketing": [
        "Describe a campaign you ran — goals, channels, results.",
        "How do you measure ROI on marketing spend?",
        "How would you grow signups 2x in 3 months on a small budget?",
        "What's your approach to SEO or content strategy with {skill}?",
        "Tell me about an experiment that failed and what you learned.",
        "How do you decide which channel to invest in first?",
    ],
    "Finance & Accounting": [
        "Walk me through a financial report or model you built.",
        "How do you validate numbers before trusting a spreadsheet?",
        "Explain variance analysis to a non-finance stakeholder.",
        "Tell me about a time your analysis changed a business decision.",
        "How do you use {skill} for forecasting or reporting?",
        "How do you keep books clean during month-end chaos?",
    ],
    "Mechanical & Core Engineering": [
        "Explain a design or analysis you did with {skill} — requirements to result.",
        "How do you apply GD&T / tolerance thinking on a real part?",
        "Walk me through how you'd troubleshoot a vibration or failure issue.",
        "What CAD/CAE workflow do you follow from concept to drawing?",
        "Safety and standards in your branch — how do they change your work?",
        "Tell me about a project where theory disagreed with the workshop.",
    ],
    "HR & Operations": [
        "How do you evaluate culture fit without bias?",
        "Describe a difficult hiring loop or HR case you managed.",
        "How do you use data/metrics in people or process decisions?",
        "Tell me about a process you improved — before/after numbers.",
        "How do you handle a conflict between two employees?",
        "How do you prioritise when everything is urgent?",
    ],
    "Business & Data Analytics": [
        "Walk me through a dashboard or analysis that changed a decision.",
        "How do you turn a vague business question into SQL/analyses?",
        "Explain a metric tree for an app like this one.",
        "How do you check data quality before presenting?",
        "Describe your Excel/Python/BI workflow with {skill}.",
        "An insight you found that surprised stakeholders — tell the story.",
    ],
    "Teaching & EdTech": [
        "How do you explain a hard concept to a struggling learner?",
        "Describe your lesson-planning process for one topic.",
        "How do you measure whether students actually learned?",
        "A class that went badly — what did you change next time?",
        "How do you use {skill} or technology in teaching?",
        "How do you handle mixed-ability classrooms?",
    ],
}

GENERIC_TECHNICAL = [
    "You mention {skill} on your resume — walk me through something real you built with it.",
    "What's the hardest technical concept you've had to learn on the job?",
    "How do you keep your {skill} skills current?",
    "Describe a project you're most proud of — what was YOUR specific contribution?",
    "If you had to teach {skill} to a junior in 15 minutes, how would you structure it?",
    "Walk me through your process from getting a task to delivering it.",
    "Tell me about a deal/project you almost lost and how you recovered it.",
    "A class/team/client that pushed back on your work — how did you respond?",
]


FILLERS = ["um", "umm", "uh", "uhh", "erm", "hmm", "like", "you know", "basically",
           "actually", "literally", "kind of", "sort of", "you see", "i mean",
           "stuff like that"]
HEDGES = ["i think", "maybe", "probably", "i guess", "not sure", "kind of",
          "sort of", "i feel like", "just a", "only a", "trying", "hopefully"]
POWER = ["led", "built", "created", "designed", "achieved", "improved", "reduced",
         "increased", "delivered", "launched", "solved", "managed", "owned",
         "implemented", "optimized", "drove", "spearheaded", "won", "wrote",
         "shipped", "grew", "cut", "automated", "trained", "mentored",
         "negotiated", "closed", "migrated", "scaled"]
STAR_MARKERS = {
    "Situation": ["when i was", "while working", "during my", "at my previous",
                  "last year", "in my final year", "back when", "during the"],
    "Task": ["responsible for", "my goal was", "i had to", "needed to",
             "my task", "was asked to", "objective was", "expected to"],
    "Action": ["i built", "i decided", "i implemented", "i created", "first i",
               "then i", "i designed", "i wrote", "i led", "i set up", "i chose"],
    "Result": ["result", "improved", "reduced", "increased", "saved", "finally",
               "in the end", "as a result", "ended up", "achieved", "%", "percent"],
}

_WORD = re.compile(r"[A-Za-z][A-Za-z'\-]*")
_NUM = re.compile(r"\d+(?:\.\d+)?\s*(?:%|percent|per cent)|\$\s?\d+|\d+(?:\.\d+)?\s*(?:k|x|hours?|days?|weeks?|months?|users?|clients?|projects?)\b")


def _tokens(text):
    return [w.lower() for w in _WORD.findall(text or "")]


def _first_name(text):
    for line in (text or "").splitlines()[:6]:
        line = line.strip()
        if re.fullmatch(r"[A-Za-z][A-Za-z .']{2,40}", line) and " " in line:
            w = line.split()[0]
            if w.lower() not in {"resume", "curriculum", "name", "cv"}:
                return w.title()
    return "the candidate"


def _personalize(template, skills, fallbacks):
    """Fill {skill}/{skill1}/{skill2} slots from the resume's real skills."""
    s = (skills + fallbacks)
    out = template
    if "{skill1}" in out:
        out = out.replace("{skill1}", s[0] if len(s) > 0 else "your main tool")
    if "{skill2}" in out:
        out = out.replace("{skill2}", s[1] if len(s) > 1 else "a second skill")
    if "{skill}" in out:
        out = out.replace("{skill}", s[0] if s else "your main tool")
    return out


def generate_questions(text, role=None, count=12):
    """Personalized interview set: behavioral + situational + field technicals.

    Deterministic: same resume+role -> same questions, in the same order.
    Returns ok=False when there isn't enough resume text to personalize from.
    """
    words = _tokens(text)
    if len(words) < 30:
        return {"ok": False,
                "error": "Need at least ~30 words of resume text to generate "
                         "personalized questions. Load your resume in the Studio first."}

    fields = match_fields(text, top_n=1).get("top_fields", [])
    top_field = role if role in FIELD_QUESTIONS else (fields[0]["field"] if fields else None)
    skills = sorted(extract_skills(text))[:6]
    field_skills = skills or ["your core skill"]

    qs = []

    # 1. resume opener (always first — interviewers almost always start here)
    qs.append({
        "id": "q-resume",
        "category": "About your resume",
        "question": ("Walk me through your resume — I see experience with "
                     + ", ".join(skills[:3] if skills else ["your main skills"])
                     + ". What are you strongest in?"),
        "tip": "Connect the dots: don't re-read sections, tell the story of your growth.",
        "model": ("My background centers on " + field_skills[0] +
                  " — I started with the fundamentals, then applied them in projects where "
                  "I delivered measurable results. My strongest area is " + field_skills[0] +
                  "; for example, [your best project + one number]."),
    })

    # 2. behavioral bank
    for i, item in enumerate(BEHAVIORAL):
        model = (item["model"].replace("{role}", top_field or "professional")
                 .replace("{achievement}", "[your biggest achievement + a number]")
                 .replace("{challenge}", "[a real obstacle you faced]")
                 .replace("{approach}", "[the method you used]")
                 .replace("{result}", "[the measurable outcome]")
                 .replace("{why}", "[what this company offers that you want]"))
        qs.append({"id": f"q-beh-{i}", "category": "Behavioral",
                   "question": item["question"] if "question" in item else item["q"],
                   "tip": item["tip"],
                   "model": _personalize(model, skills, field_skills)})

    # 3. situational
    for i, item in enumerate(SITUATIONAL):
        model = (item["model"].replace("{achievement}", "[what you delivered under pressure]"))
        qs.append({"id": f"q-sit-{i}", "category": "Situational",
                   "question": item["q"], "tip": item["tip"],
                   "model": _personalize(model, skills, field_skills)})

    # 4. field technicals (personalized with the candidate's own skills)
    bank = FIELD_QUESTIONS.get(top_field, GENERIC_TECHNICAL)
    for i, q in enumerate(bank):
        per = _personalize(q, skills, field_skills)
        qs.append({"id": f"q-tech-{i}", "category": f"Technical · {top_field or 'General'}",
                   "question": per,
                   "tip": ("Structure: direct answer first → concrete example from YOUR "
                           "experience → the 'why'/trade-offs → measurable result."),
                   "model": ("Direct answer in one sentence, then: \"In my project using "
                             + field_skills[0] + ", I [what you did], which [result]. "
                             "The trade-off I considered was [alternative] — I chose this "
                             "because [reason].\"")})

    out = qs[:max(1, count)]
    return {"ok": True, "field": top_field or "General", "skills": skills,
            "count": len(out), "questions": out}


# ------------------------------------------------------------------ scoring
def _count_phrases(text, phrases):
    low = (text or "").lower()
    hits = {}
    for p in phrases:
        pat = re.compile(r"(?<![a-z'])" + re.escape(p) + r"(?![a-z'])")
        c = len(pat.findall(low))
        if c:
            hits[p] = c
    return hits


def _star_check(low):
    found = {}
    for part, markers in STAR_MARKERS.items():
        found[part] = any(m in low for m in markers)
    return found


def _relevance(question, answer, role_skills):
    stop = {"this", "that", "with", "have", "from", "your", "about", "what",
            "when", "where", "their", "there", "would", "could", "should", "them",
            "they", "you", "and", "the", "for", "are", "was", "were", "how"}
    q_words = {w for w in _tokens(question) if len(w) > 4 and w not in stop}
    a_words = set(_tokens(answer))
    skill_hits = [s for s in (role_skills or []) if s.lower() in (answer or "").lower()]
    q_overlap = len(q_words & a_words) / max(len(q_words), 1)
    return min(1.0, q_overlap * 1.6), skill_hits


def score_answer(question, answer, role_skills=None, category="", duration_sec=None):
    """Score a spoken/typed answer. Returns sub-scores + explainable feedback."""
    words = _tokens(answer)
    n = len(words)
    if n < 10:
        return {"ok": False,
                "error": "Answer too short to evaluate (10+ words, aim for 60–120)."}
    low = (answer or "").lower()

    # -- structure/length: ideal 45-160 words ---------------------------------
    if n < 30:
        length = n / 30 * 0.55
    elif n <= 160:
        length = 0.55 + 0.45 * ((n - 30) / 40 if n <= 70 else 1.0)
        length = min(1.0, length)
    else:
        length = max(0.35, 1.0 - (n - 160) / 300)
    length = round(min(1.0, max(0.0, length)), 3)

    # -- delivery: fillers & hedging ------------------------------------------
    filler_hits = _count_phrases(low, FILLERS)
    filler_count = sum(filler_hits.values())
    hedge_hits = _count_phrases(low, HEDGES)
    hedge_count = sum(hedge_hits.values())
    per100 = (filler_count + 0.6 * hedge_count) / max(n, 1) * 100
    delivery = round(max(0.0, min(1.0, 1.0 - per100 / 8)), 3)  # 8+/100w = zero

    # -- confidence: power verbs + metrics ------------------------------------
    power_hits = [p for p in POWER if re.search(r"\b" + re.escape(p), low)]
    metric_hits = _NUM.findall(low)
    confidence = min(1.0, 0.28 * len(power_hits) + 0.24 * len(metric_hits)
                     + (0.15 if "i'm confident" in low or "i am confident" in low else 0)
                     - 0.10 * hedge_count)
    confidence = round(max(0.0, confidence), 3)

    # -- completeness: STAR (or technical specificity) -------------------------
    star = _star_check(low)
    star_got = sum(1 for v in star.values() if v)
    is_technical = (category or "").lower().startswith("technical")
    if is_technical:
        rel_ratio, skill_hits = _relevance(question, answer, role_skills)
        completeness = round(min(1.0, 0.4 + 0.3 * rel_ratio + 0.15 * len(metric_hits)
                                 + 0.15 * (1 if skill_hits else 0)), 3)
    else:
        completeness = round(0.25 * star_got, 3)
        rel_ratio, skill_hits = _relevance(question, answer, role_skills)

    # -- relevance --------------------------------------------------------------
    # Behavioral/situational questions are open and personal — a great story
    # rarely echoes the question's wording, so floor relevance for them.
    if not is_technical:
        rel_ratio = max(rel_ratio, 0.5)
    relevance = round(rel_ratio, 3)

    # -- pace (voice only) -------------------------------------------------------
    pace = None
    if duration_sec and duration_sec > 3:
        wpm = round(n / duration_sec * 60)
        if 110 <= wpm <= 170:
            pace_score = 1.0
        elif 90 <= wpm < 110 or 170 < wpm <= 190:
            pace_score = 0.7
        elif 70 <= wpm < 90 or 190 < wpm <= 210:
            pace_score = 0.4
        else:
            pace_score = 0.15
        pace = {"wpm": wpm, "score": pace_score}

    weights = {"structure": 0.18, "delivery": 0.22, "confidence": 0.20,
               "completeness": 0.22, "relevance": 0.18}
    parts = {"structure": length, "delivery": delivery, "confidence": confidence,
             "completeness": completeness, "relevance": relevance}
    if pace:
        parts["delivery"] = round(0.6 * delivery + 0.4 * pace["score"], 3)
    total = round(100 * sum(weights[k] * parts[k] for k in weights))

    if total >= 80:
        band, color = "Interview-ready", "quality"
    elif total >= 60:
        band, color = "Solid — polish the details", "good"
    elif total >= 40:
        band, color = "Needs practice", "warn"
    else:
        band, color = "Start over with the structure below", "risk"

    feedback = []
    if n < 45:
        feedback.append("Too short — interviewers want substance. Aim for 60–120 words.")
    elif n > 190:
        feedback.append("Too long — cut to the essential story; ~90 seconds max when speaking.")
    if filler_count:
        top = sorted(filler_hits.items(), key=lambda kv: -kv[1])[:3]
        feedback.append("Filler words (" + ", ".join(f'"{w}" ×{c}' for w, c in top)
                        + ") — pause silently instead; it sounds MORE confident.")
    if hedge_count:
        feedback.append("Hedging language (" + ", ".join(sorted(hedge_hits)[:3])
                        + ") weakens your answer. State things directly.")
    if not metric_hits:
        feedback.append("No numbers anywhere — one metric (% saved, users reached, time cut) "
                        "makes an answer 3× more believable.")
    if not is_technical and star_got < 4:
        missing = [k for k, v in star.items() if not v]
        feedback.append("STAR structure incomplete — missing: " + ", ".join(missing) + ".")
    if power_hits:
        feedback.append("Good power verbs: " + ", ".join(power_hits[:5]) + ". ✔")
    if skill_hits:
        feedback.append("Nice — you referenced role skills: " + ", ".join(skill_hits[:4]) + ". ✔")
    if pace and pace["score"] < 0.7:
        feedback.append(f"Speaking pace {pace['wpm']} wpm — ideal is 110–170. "
                        + ("Slow down and breathe." if pace["wpm"] > 170 else "Pick up the energy a bit."))

    return {"ok": True, "score": total, "band": band, "color": color,
            "parts": parts, "weights": weights,
            "words": n, "fillers": filler_hits, "hedges": hedge_hits,
            "power_verbs": power_hits[:6], "metrics_found": metric_hits[:5],
            "star": star if not is_technical else None,
            "skill_hits": skill_hits, "pace": pace, "feedback": feedback}
