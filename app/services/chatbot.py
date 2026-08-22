"""Lens — the AI career-counselor chatbot.

Uses the Claude API when ANTHROPIC_API_KEY is set; otherwise a capable
local counselor handles the platform + career intents. Both paths always get
tried in order: Claude → local counselor."""
import os

SYSTEM_PROMPT = """You are Lens, the built-in career counselor of TruthLens AI —
a platform with 5 tools: AI Resume Detector, Resume Quality Checker, Resume
Fixer, AI Video Detector, and a Career & Job Recommender.

Personality: warm, concise, encouraging, and practical. You give specific,
actionable advice with numbered steps when helpful. You keep replies under
~180 words unless the user asks for depth. You never make up job listings.
When users ask about their scores, explain that higher Resume Score (out of
100) is better, and that AI-probability is a percentage likelihood of being
AI-generated with visible reasoning — never a definitive verdict."""


def reply(message, history=None, user_context=None, app_config=None):
    history = history or []
    user_context = user_context or {}
    key = (app_config or {}).get("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_API_KEY")
    if key:
        ans = _claude(message, history, user_context, key,
                      (app_config or {}).get("CLAUDE_MODEL", "claude-sonnet-4-5"))
        if ans:
            return {"reply": ans, "engine": "claude"}
    return {"reply": _local(message, user_context), "engine": "local"}


def _claude(message, history, user_context, key, model):
    try:
        import anthropic
        client = anthropic.Anthropic(api_key=key, timeout=25)
        msgs = [{"role": h["role"], "content": h["content"]}
                for h in history[-8:] if h.get("role") in ("user", "assistant")]
        ctx = ""
        if user_context:
            bits = []
            if user_context.get("last_score") is not None:
                bits.append(f"their latest Resume Score is {user_context['last_score']}/100")
            if user_context.get("top_field"):
                bits.append(f"their top career-field match was {user_context['top_field']}")
            if user_context.get("name"):
                bits.append(f"their name is {user_context['name']}")
            if bits:
                ctx = "\n\nContext about this user: " + "; ".join(bits) + "."
        msgs.append({"role": "user", "content": message})
        resp = client.messages.create(
            model=model, max_tokens=600,
            system=SYSTEM_PROMPT + ctx, messages=msgs)
        return resp.content[0].text.strip()
    except Exception:
        return None


# ---------------------------------------------------------------- local bot
# Intent engine v2 — word-boundary phrase matching (never .includes, which once
# matched "hi" inside "this"/"which" and triggered the greeting for half of all
# questions), specific intents checked before generic ones, skill & field
# entity extraction from the resume taxonomy, and a fallback that reacts to the
# actual question instead of repeating one canned line.
import re

from .career_match import FIELDS, extract_skills


def _has(text, *phrases):
    """Word-boundary phrase match — 'hi' must not match 'this' or 'machine'."""
    for p in phrases:
        if re.search(r"(?<![a-z])" + re.escape(p) + r"(?![a-z])", text):
            return True
    return False


FIELD_ROADMAPS = {
    "Software Engineering": (
        "DSA in your language of choice + one web framework (Flask/Django or Node)",
        "two full-stack projects (auth + database + deployed), e.g. a job-tracker app",
        "flagship project with tests + CI, steady GitHub activity, 150+ DSA problems"),
    "Data Science & AI": (
        "Python + NumPy/Pandas + statistics basics, one ML course completed end to end",
        "two projects: an EDA dashboard + a scikit-learn model with proper validation",
        "one end-to-end ML project (data→model→demo), a Kaggle entry, results written up like a report"),
    "Cloud & DevOps": (
        "Linux + networking basics + one cloud's free tier (AWS or GCP)",
        "dockerize two of your projects, add CI/CD on GitHub Actions, infra notes in Terraform",
        "a minikube/k3s cluster demo with a monitoring stack + a public architecture write-up"),
    "Cybersecurity": (
        "networking (TCP/IP, HTTP) + Linux + Python scripting",
        "OWASP Top 10 hands-on: Juice Shop + your first 30 TryHackMe rooms",
        "home-lab write-ups, CTF scoreboard, a responsible-disclosure style report"),
    "Product Management": (
        "product sense: teardowns of 3 apps you love, metrics trees for each",
        "run one tiny real project: spec → mock → ship → measure with 5 users",
        "a portfolio of case studies + one metrics-driven improvement story you can narrate"),
    "UI/UX Design": (
        "Figma fundamentals + design principles (hierarchy, contrast, spacing)",
        "redesign two real flows (signup, checkout) with 3-user hallway tests",
        "case-study portfolio + one small design-system contribution"),
    "Digital Marketing": (
        "marketing fundamentals + analytics (GA4) + one channel deep (SEO or short video)",
        "grow something real for 30 days — a page, newsletter or community — and log numbers",
        "a case study with funnel metrics and A/B test results"),
    "Finance & Accounting": (
        "Excel advanced (pivots, lookups, Power Query) + accounting basics",
        "two dashboards: a personal finance tracker + public-dataset analysis with SQL",
        "a financial-modeling case study + one certification module (NCFM/CFA-style)"),
    "HR & Operations": (
        "HR fundamentals + labor-law basics + structured-interview design",
        "run one recruitment drive end-to-end (club/campus), track funnel metrics in a sheet",
        "a people-analytics mini-project + employer-branding content samples"),
    "Mechanical & Core Engineering": (
        "your branch's core subjects + SolidWorks/AutoCAD proficiency + basic GD&T",
        "two hands-on projects (college club, SAE team, repair/fabrication) with photos and numbers",
        "an industrial internship report + GATE/PSU prep plan + a documented design portfolio"),
    "Business & Data Analytics": (
        "Excel advanced + SQL + one BI tool (Power BI/Tableau) + statistics refresher",
        "two public-dataset projects: an interactive dashboard + a written insight report",
        "a business case study with metric trees + a portfolio of 3 dashboards"),
    "Teaching & EdTech": (
        "deep subject mastery + pedagogy basics (lesson planning, assessment design)",
        "teach/tutor real learners weekly; record and review two demo lessons",
        "a content portfolio (notes/videos) + B.Ed/CTET prep if school teaching is the goal"),
}

ROLE_TO_FIELD = {
    "data scientist": "Data Science & AI", "data science": "Data Science & AI",
    "ml engineer": "Data Science & AI", "machine learning engineer": "Data Science & AI",
    "ai engineer": "Data Science & AI", "devops": "Cloud & DevOps",
    "artificial intelligence": "Data Science & AI",
    "cloud engineer": "Cloud & DevOps", "sre": "Cloud & DevOps",
    "security": "Cybersecurity", "penetration": "Cybersecurity",
    "cybersecurity": "Cybersecurity", "information security": "Cybersecurity",
    "cyber security": "Cybersecurity", "ethical hacker": "Cybersecurity",
    "web developer": "Software Engineering", "web development": "Software Engineering",
    "frontend": "Software Engineering",
    "backend": "Software Engineering", "full stack": "Software Engineering",
    "fullstack": "Software Engineering", "software engineer": "Software Engineering",
    "software developer": "Software Engineering", "app developer": "Software Engineering",
    "product manager": "Product Management", "project manager": "Product Management",
    "business analyst": "Business & Data Analytics", "designer": "UI/UX Design",
    "ui ux": "UI/UX Design", "ux": "UI/UX Design", "graphic": "UI/UX Design",
    "digital marketing": "Digital Marketing", "marketing": "Digital Marketing",
    "seo": "Digital Marketing",
    "content writer": "Digital Marketing", "social media": "Digital Marketing",
    "finance": "Finance & Accounting", "accountant": "Finance & Accounting",
    "analyst": "Business & Data Analytics", "data analyst": "Business & Data Analytics", "hr": "HR & Operations",
    "recruiter": "HR & Operations", "sales": "Digital Marketing",
    "business development": "Digital Marketing", "bda": "Digital Marketing",
    "operations": "HR & Operations", "supply chain": "HR & Operations",
    "mechanical": "Mechanical & Core Engineering", "civil": "Mechanical & Core Engineering",
    "electrical": "Mechanical & Core Engineering", "teacher": "Teaching & EdTech",
    "teaching": "Teaching & EdTech", "professor": "Teaching & EdTech",
    "nurse": "Healthcare & Life Sciences", "pharma": "Healthcare & Life Sciences",
    "doctor": "Healthcare & Life Sciences",
}

RESUME_TIPS = """Here are the 5 highest-impact resume fixes:

1. **Quantify everything** — "Improved API speed by 40%" beats "improved API speed".
2. **Open bullets with action verbs** — Led, Built, Automated, Optimized.
3. **Kill the buzzwords** — "team player" tells recruiters nothing; outcomes do.
4. **One column, no tables** — ATS parsers scramble fancy layouts.
5. **Tailor per job** — mirror the exact skills in the job description.

Paste your resume in the **Resume Studio** and I'll tell you which of these *you* need most."""

INTERVIEW_TIPS = """A framework that works for almost any round:

1. **STAR every story** — Situation, Task, Action, Result — and end with a number.
2. **Prepare 5 stories** — achievement, failure, conflict, leadership, learning. 80% of questions map to these.
3. **1-minute self-intro** — present role → core strength → one metric win → why this company.
4. **Ask them questions** — "What does success look like in 90 days?" signals seniority.
5. **Practice out loud** — you only hear the "um"s when you speak.

Better: open the **🎤 Interview Prep** tab — it generates questions from *your* resume, lets you answer by voice, and scores fillers, confidence and STAR structure."""

FEATURES = """Everything TruthLens AI does, at a glance:

1. **📊 Resume Quality Check** — score /100 across contact, structure, language, impact & ATS, with a fix per issue
2. **🤖 AI Resume Detector** — how AI-written your text *looks*, with the exact flagged sentences (probability, never a verdict)
3. **🛠️ Resume Fixer** — auto-repairs issues and exports clean DOCX/PDF
4. **🔥 Sentence Heatmap + Humanizer** — every sentence colored by AI-look, with honest rewrite suggestions
5. **🧭 Careers & Jobs** — skill extraction → 12-field fit radar → ranked job listings
6. **🎯 JD Match** — paste a job post → match score, missing keywords, tailoring plan
7. **✉️ Cover Letter Generator** — tailored letter from YOUR resume facts + the JD; never invents anything, [brackets] flagged with a fill-checklist
8. **📄 ATS Templates** — 4 machine-safe layouts (Classic / Technical / Fresher / Compact); content rearranged never invented, every render re-parsed to prove ATS-readability, DOCX + PDF exports
9. **🎤 Interview Prep** — questions from your resume, answer by voice, scored on fillers & STAR
10. **🎬 Media Detector** — deepfake/AI-generation signal scan on videos *and photos*
11. **📑 PDF Report** — the whole analysis as one download

Paste your resume in the **Resume Studio** — then ask me about any result."""



BIGTECH_TIPS = """Getting into Google-class companies:

1. **DSA is the gate** — 150–250 problems (arrays → graphs → DP); LeetCode/Codeforces, most-filtered round
2. **Projects with depth** — one system you can discuss end-to-end (choices, tradeoffs, scale)
3. **Fundamentals** — OS, DBMS, networks, OOP: they surface in every product-company loop
4. **Open source / competitive programming** — visible, verifiable signal outside college brand
5. **Referrals matter more than brands** — alumni on LinkedIn, a short specific note
6. **Off-campus season** — hiring challenges, Internshala, career pages

Reality check: service companies → product companies is a very common, very doable 2-year route. Ask me a **roadmap for Software Engineering** for the exact 90-day start."""

AFTER_SCHOOL = """Choosing a stream/course after 10th–12th:

**If you like building things with logic** → Computer Science (BTech/BCA) — widest job market, learnable mostly free online
**Hands-on machines/structures** → Mech/Civil/Electrical core branches — slower start, solid with GATE/PSU options
**Numbers & business** → B.Com + certifications, or BBA → MBA later
**Life sciences** → MBBS/BDS/Nursing/Pharma — long but stable
**Design/creative** → UI/UX (no degree needed — a Figma portfolio) or NID/NIFT

Honest rules: (1) interest × market × daily-grind tolerance beats "highest package" lists; (2) college tier matters less than projects + internships by final year; (3) you can pivot — plenty of tech toppers never studied CS.

Tell me which subjects you actually enjoy and I'll narrow it down with you."""

EARN_MONEY = """Earning as a student/fresher — the routes that actually pay:

1. **Freelancing a real skill** — video editing, web dev, design, writing: build 3 samples → Fiverr/Upwork/direct DMs. ₹500–5k per gig to start, doubles as portfolio
2. **Stipend internships** — Internshala "with stipend" filter; ₹5–20k/month
3. **Teach what you know** — tuition, Chegg/Toppr solving, cohort TA (₹10–30k once good)
4. **Content (slow but compounding)** — YouTube/Instagram in a niche you can sustain 100 uploads in
5. **Campus gigs** — fest sponsorship, club projects, lab assistant roles

Straight talk: "passive income with zero skill" reels are the scam; a boring skill + 90 consistent days is the actual cheat code. Want the ladder? Ask "roadmap for web development" or "for digital marketing"."""

MASTERS_GUIDE = """Masters abroad / MBA — the honest decision frame:

**MS abroad (US/Canada/Germany/UK/Ireland):** strong for depth + global salary bands; cost ₹25L–60L unless funded (TA/RA, scholarships; Germany ~free tuition). Timeline: tests (GRE/IELTS) → SOP + LORs → December deadlines → visa.
**MBA (India/abroad):** worth it mainly from top-tier programs (IIMs/ISB) — a reset into management; mid-tier rarely pays back.
**MS vs MBA:** MS if you love the technical craft; MBA for business/leadership tracks, ideally with 2–4 yrs experience.
**Country shortlist logic:** Germany (cheap, engineering), Canada (PR-friendly), US (biggest market, visa lottery), UK (1-yr masters, costly), Ireland (tech hub, easier stay-back).

Don't start with countries — start with: what job do I want in 5 years, and which route shortens that path?"""

GOVT_JOBS = """Government jobs (sarkari) playbook:

1. **Pick ONE lane** — UPSC/state PSC (policy), SSC CGL (ministries), banking (IBPS/SBI PO), railways, defence, PSU via GATE. Splitting prep kills both.
2. **Previous-year papers are the real syllabus** — solve 10 years' worth, twice
3. **Current affairs daily** (20–30 min) + one monthly compilation
4. **Eligibility + age math first** — category, attempts, cutoffs; read the official notification PDF, not YouTube summaries
5. **Keep a parallel skill** — a years-long prep with no employability backup is the biggest regret story

And keep a private-sector resume warm in parallel — a Quality Check here keeps it ready in a day."""

ENGLISH_TIPS = """English & communication — fastest working plan:

1. **Input flood:** podcasts/YouTube at 1.25× on topics you LIKE, 30–45 min daily — subtitles off after week 2
2. **Speak daily, out loud, alone:** 5 minutes describing your day + record yourself weekly; compare week 1 vs week 4
3. **Learn chunks, not words:** "That makes sense", "From my experience…" — connectors > vocabulary
4. **Shadowing:** repeat 60-second clips of a good speaker line-by-line, matching rhythm
5. **Interviews:** write answers out, then practice spoken — the 🎤 Interview Prep here scores fillers ("um") and pace

30 days of this beats a year of grammar books. Confidence comes from reps, not rules."""

OFFER_FRAMEWORK = """Comparing two job offers — score what actually compounds:

1. **Learning curve** (mentors, modern stack, real users) — ×3 weight; this is your NEXT salary
2. **Manager & team** (DM future teammates on LinkedIn) — ×3
3. **Brand for your next jump** — ×2
4. **Role clarity** — real work vs support bench — ×2
5. **Total CTC** (ignore joining-bonus glitter) — ×1.5
6. **Location/remote + hours** — ×1

Early career → pick learning + manager even at ₹1–2L less; it pays back by jump #2. And negotiate politely before deciding — half of asks get something extra."""

JOKE_LINES = [
    "Why did the developer go broke? He used up all his cache. 😅 …Okay, back to work — want me to look at your resume?",
    "Interviewer: 'What's your biggest weakness?' Candidate: 'Honesty.' Interviewer: 'I don't think honesty is a weakness.' Candidate: 'I don't care what you think.' 😄 Now — shall we prep *your* answers?",
    "My resume's greatest skill? 'Works well under pressure' — written at 3 AM before the deadline. 😅 Want a real score? Paste it in the Studio.",
]

def _field_for(text):
    for role, field in ROLE_TO_FIELD.items():
        if _has(text, role):
            return field
    return None


def _skills_in(text):
    try:
        return sorted(extract_skills(text))[:6]
    except Exception:
        return []


def _roadmap(field):
    foundation, build, proof = FIELD_ROADMAPS.get(field, (
        "one structured course on the fundamentals",
        "two small real projects",
        "one flagship project + tailored applications"))
    return (f"A 90-day roadmap for **{field}**:\n\n"
            f"**Days 1–30 — Fundamentals**\n{foundation}\n\n"
            f"**Days 31–60 — Build**\n{build}\n\n"
            f"**Days 61–90 — Proof & outreach**\n{proof}\n"
            "+ apply to 10 tailored roles/week and re-check your Resume Score after each phase 📈")



TOPIC_SKIP = frozenset(
    "my the a an new tech it this that good best right any some what which your our their "
    "about for into towards toward like love with in on as at of to is are do does how why be "
    "stuff things line path field job jobs work scope future me you".split())


def _role_card(field):
    return (f"**{field}** \u2014 solid choice if it matches your profile:\n\n"
            "\u2022 **Demand**: steady hiring across product and services companies\n"
            "\u2022 **Entry proof that works**: 2\u20133 real projects + internships, not certificate stacks\n"
            f"\u2022 **Fastest route**: ask me \"roadmap for {field}\" \u2014 I'll lay out 90 days step by step.\n\n"
            "Run \U0001f9ed Careers with your resume to see how close you already are.")


def _unknown_field_reply(topic):
    t = topic.title()
    return (f"**{t}** \u2014 honest answer: I track 12 tech-adjacent career fields, and {topic} isn't one of them, "
            "so I won't pretend to rank its job market.\n\n"
            "But the *method* is universal: (1) list your transferable skills, (2) find where they meet market demand, "
            "(3) build 90 days of proof.\n\nIf you're weighing tech-adjacent paths, paste your resume \u2192 "
            "\U0001f9ed Careers ranks all 12 fields by fit.")

FALLBACK_STOPWORDS = frozenset(
    "about would could should their there where which what when then than with from have this "
    "that your you are they them will shall into just really actually please tell know want need "
    "like also does done been being only because between before after".split())


def _fallback(message, ctx):
    """Never one canned answer: 4 visually distinct variants, always leading with
    the user's own topic, always honest about local scope."""
    m = message.strip()
    words = re.findall(r"[A-Za-z][A-Za-z'\-]*", m.lower())
    topic = next((w for w in reversed(words) if len(w) > 4 and w not in FALLBACK_STOPWORDS), None) \
        or next((w for w in reversed(words) if len(w) > 4), "that")
    pick = sum(ord(c) for c in m)
    variants = [
        (f"**{topic.capitalize()}** — I don't want to guess at that one: my brain runs locally and is career-only, "
         "so a made-up answer would be worse than none.\n\nWhat I *can* nail for you:\n"
         "• **Resume** — paste it in the Studio → score + exact fixes\n"
         "• **Career direction** — \"roadmap for data science\", \"which field fits me?\"\n"
         "• **Interviews & salary** — frameworks that actually work"),
        (f"Honest scope-check: **{topic}** isn't something I track — I'm Lens, a career copilot, not a general chatbot.\n\n"
         "If there's a career angle to your question (skill, job, degree choice, interview), re-ask it that way and "
         "I'll give you a detailed answer. Otherwise the **chat widget's quick-chips** below show my sharpest topics."),
        (f"That's a bit outside my lane — I specialise in resumes, careers, interviews and the tools on this site.\n\n"
         f"If **{topic}** relates to your studies or job hunt, add one line of context (your field/level/goal) and "
         "I'll do my best.\n\nMeanwhile, try: \"score my resume\", \"roadmap for web development\", or \"interview tips\"."),
        (f"I'd rather admit limits than bluff: I run 100% locally, so **{topic}** is beyond my knowledge.\n\n"
         "My home turf:\n1. Resume scoring, AI-text detection, one-click fixing\n"
         "2. 12 career fields + 90-day roadmaps\n3. Interview prep with voice answers\n"
         "4. Salary, offers, fresher strategy\n\nPick one — or paste your resume and I'll take it from there."),
    ]
    return variants[pick % len(variants)]


def _local(message, ctx=None):
    ctx = ctx or {}
    m = (message or "").lower().strip()
    if not m:
        return "Ask me anything about your resume, career direction, interviews or how the tools work."

    # 1. pure farewell / thanks / greeting — strict, and only when that's the whole point
    core = m.strip(" !?.,😊🙏👋")
    if _has(core, "bye", "goodbye", "see you", "good night", "tata"):
        return "Good luck out there! 🚀 One last tip: quantify your bullets — numbers get interviews. Ping me anytime."
    if _has(core, "thanks", "thank you", "thank", "thx", "shukriya") and len(core) < 30:
        return "Anytime! 🙌 Re-check your resume whenever you add a project — the Dashboard charts your score over time; it's genuinely satisfying to watch it climb."
    if re.fullmatch(r"(hello|hii?|hey+|namaste|yo|hola|good (morning|afternoon|evening|day))( there| team| everyone| guys| all)?[ .!👋]*", core):
        name = f" {ctx['name'].split()[0]}" if ctx.get("name") else ""
        return (f"Hey{name}! 👋 I'm **Lens**, your career copilot — I know your scores, all 7 tools here, "
                "resume strategy, career fields and interview prep.\n\nWhat's on your mind?")

    # 2. identity
    if _has(m, "your name", "who are you", "what are you") and len(m) < 40:
        return ("I'm **Lens** 🤖 — the built-in career copilot of TruthLens AI. I run locally for career & "
                "platform questions, and I upgrade automatically to Claude when the server has an API key. "
                "What can I do for you?")

    # 3. score questions (ctx-aware)
    if (_has(m, "score", "marks", "grade", "rating") and _has(m, "my", "resume", "cv", "check")) or \
       _has(m, "my score", "check my resume", "rate my resume", "resume score") or \
       (_has(m, "resume", "cv") and _has(m, "good", "okay", "fine", "bad", "review", "improve my")):
        # use their stated number if they gave one ("I got 42 — what does that mean?")
        stated = re.search(r"(?<![\d.])(100|[1-9]?\d)\s*(?:/\s*100|%|marks?|score|points?)?(?![\d.])", m)
        s = ctx.get("last_score")
        if s is None and stated:
            s = int(stated.group(1))
        if s is not None:
            verdict = ("excellent — fine-tune with quantified bullets and you're done." if s >= 85 else
                       "solid. Push past 85 by clearing the high-severity issues first — they're labeled in the report." if s >= 70 else
                       "below the shortlist bar. Run the Fixer, then add one metric per bullet — those two moves alone usually add 10–15 points.")
            return (f"Your latest Resume Score is **{s}/100** — {verdict}\n\n"
                    "Want the exact issues? They're in the Studio's Quality panel — or ask me \"what makes a resume score high?\" for the recipe.")
        return ("You don't have a score yet — paste your resume in the **Resume Studio** → **Quality Check** "
                "(takes ~3 seconds). 85+ is shortlist territory.\n\n" + RESUME_TIPS)

    # 4. rewrite / translate / fix-this-text requests (the exact case that broke before)
    if _has(m, "translate", "correct this", "fix this", "rephrase", "paraphrase", "grammar",
            "natural english", "rewrite this", "improve this sentence", "make it correct"):
        return ("If that text is **resume content** — paste it into the Studio: the **Fixer** rewrites weak lines "
                "professionally (\"responsible for…\" → \"Led…\") with a before→after preview.\n\n"
                "If it's **interview phrasing** — the 🎤 Interview Prep scores your spoken answer and shows a model answer.\n\n"
                "Honest note: I'm a career copilot, not a translation engine — but tell me the *goal* of the sentence "
                "(email to HR? summary line? answer draft?) and I'll draft it with you.")

    # 5. AI detector questions
    if _has(m, "ai detector", "ai score", "ai probability", "ai-generated", "ai generated", "chatgpt",
            "is my text ai", "detect ai", "ai writing", "humanize", "plagiarism",
            "ai written", "written by ai", "ai likha", "ai content", "ai text", "ai check") \
       and not _has(m, "photo", "image", "picture", "selfie", "pic", "video"):
        return ("The **AI Detector** estimates how AI-written text *looks*: burstiness (sentence-length rhythm), "
                "vocabulary variety, formal-connector density and a bank of stock LLM phrases — then shows the exact "
                "sentences it flagged and why.\n\nTwo honest notes: it's a **probability, never proof**; and to sound "
                "more *you* — vary sentence lengths, delete stock phrases (\"delve\", \"results-driven\"), and add "
                "specifics only you could know. Run it in the Studio's 🤖 panel.")

    # 6. video / deepfake
    if _has(m, "video", "deepfake", "deep fake", "manipulated",
            "photo", "image", "picture", "selfie"):
        return ("The **🎬 Media Lab** scans **videos** (frame texture uniformity, face stability, temporal jumps → "
                "per-frame timeline) and now **photos** too (detail evenness + sensor-noise floor → AI-generation "
                "probability). Honest limit: signal heuristics, not a trained model — a probability with reasoning, never proof.\n\n"
                "Upload tips: videos — **MP4 (H.264) under 256 MB** (phone HEVC .mov usually needs converting); "
                "photos — JPG/PNG/WEBP straight in.")

    # 7. interview
    if _has(m, "interview", "hr round", "technical round", "tell me about yourself",
            "behavioural", "behavioral"):
        return INTERVIEW_TIPS

    # 8. JD matching & tailoring
    if _has(m, "job description", "jd match", "match score", "tailor", "ats keywords", "job post",
            "keyword match", "tailoring"):
        return ("Use **🎯 Match a Job** in the Studio: paste the job post → ATS match score /100, the exact required "
                "skills you're missing, keyword gaps, and a tailoring plan (what to strengthen vs what to add only "
                "if true).\n\nGolden rule: mirror the posting's *exact* keywords in bullets where you have real proof — "
                "never claim skills you can't defend in the interview.")

    # 9. ATS / format / template questions
    if _has(m, "ats", "template", "layout", "photo", "columns") and _has(m, "resume", "cv", "ats"):
        return ("ATS-safe formatting rules:\n\n"
                "1. **One column** — no tables, text boxes or columns\n"
                "2. **Standard headings** — Experience, Education, Skills (parsers look for these)\n"
                "3. **No photo/graphics** for corporate roles\n"
                "4. **Real text, not images of text** — DOCX or text-based PDF\n"
                "5. **Keywords from the job post** in bullets — 🎯 JD Match verifies they're all there.\n\n"
                "The Quality Checker's ATS category scores all of this automatically.")

    # 10. salary
    if _has(m, "salary", "package", "ctc", "negotiate", "pay scale", "stipend", "maangna"):
        return ("Salary strategy that actually works:\n\n"
                "1. **Never say a number first** — ask the budgeted range for the role\n"
                "2. **Anchor with market data** — AmbitionBox/Glassdoor for your city + stack\n"
                "3. **Negotiate the whole package** — base, bonus, learning budget, WFH days, joining bonus\n"
                "4. **Competing offers are the biggest lever** — run processes in parallel\n"
                "5. Stay warm — it's a partnership, not a battle.\n\n"
                "Freshers in India: know your tier's typical band and aim at the top of it, not above it.")

    # 10a. "my name is X" — acknowledge by name
    nm = re.search(r"\b(?:my name is|this is|call me)\s+([A-Za-z]{2,20})\b", message, re.I)
    if nm and len(m) < 60:
        who = nm.group(1).capitalize()
        return (f"Nice to meet you, **{who}**! 🙌 I'm Lens — I can score your resume, show which of 12 career "
                f"fields fits you, match a job post, or drill you for interviews.\n\nWhere shall we start, {who}?")

    # 10b. big tech / dream companies
    if _has(m, "google", "faang", "maang", "microsoft", "netflix", "big tech", "product based",
            "product-based", "faang company") or (_has(m, "amazon", "meta") and _has(m, "job", "career", "company", "hire")):
        return BIGTECH_TIPS

    # 10c. after school / stream & course picking
    if _has(m, "after 12th", "after 10th", "12th ke baad", "10th ke baad", "which stream",
            "which course", "best course", "after graduation", "btech or", "b.tech or",
            "science or commerce", "which degree", "best degree"):
        return AFTER_SCHOOL

    # 10d. earn money / freelancing / side income
    if _has(m, "earn money", "make money", "earn online", "paisa", "side income", "side hustle",
            "passive income", "freelance", "freelancing", "earn as a student"):
        return EARN_MONEY

    # 10e. masters / MBA / study abroad
    if _has(m, "masters", "study abroad", "mba", "gre", "gmat", "ielts", "toefl",
            "best country", "which country", "ms in", "ms abroad", "scholarship"):
        return MASTERS_GUIDE

    # 10f. government jobs
    if _has(m, "government job", "sarkari", "upsc", "ssc", "bank exam", "civil service",
            "railway exam", "psu"):
        return GOVT_JOBS

    # 10g. english / communication
    if _has(m, "improve english", "english speaking", "communication skill", "communication skills",
            "soft skill", "soft skills", "speak english", "stage fear", "public speaking"):
        return ENGLISH_TIPS

    # 10h. comparing offers
    if _has(m, "two offers", "two job offers", "which offer", "compare offers", "offer letter",
            "multiple offers"):
        return OFFER_FRAMEWORK

    # 10i. joke
    if _has(m, "joke", "make me laugh", "something funny", "bored"):
        return JOKE_LINES[sum(ord(c) for c in m) % len(JOKE_LINES)]

    # 11. career direction (ctx-aware)
    if _has(m, "which field", "career", "confused", "switch", "what should i do", "future",
            "right for me", "best field", "scope"):
        skills = _skills_in(m)
        if skills and not _has(m, "my resume"):
            sk = skills[0]
            fields = [f for f, spec in FIELDS.items() if sk in spec["skills"]][:2]
            extra = f" Also detected: {', '.join(skills[1:3])}." if len(skills) > 1 else ""
            return (f"**{sk.title()}** is genuinely valuable — it powers **{' and '.join(fields) if fields else 'several fields'}**.{extra}\n\n"
                    f"To make it count on a resume: (1) one guided course → (2) a real project using {sk} with a number "
                    f"in the outcome → (3) list it with proof: \"Cut report time 60% using {sk}\".\n\n"
                    f"Want the plan? Ask \"roadmap for {fields[0] if fields else sk}\".")
        field_here = _field_for(m)
        if field_here:
            return _role_card(field_here)
        # honest echo when they ask about a field I don't track ("what about gardening career?")
        cidx = m.find("career")
        if cidx > 0:
            toks = [w for w in re.findall(r"[a-z][a-z\-]{2,20}", m[:cidx]) if w not in TOPIC_SKIP]
            topic = toks[-1] if toks else None
            if topic and not _field_for(topic) and not _skills_in(topic) \
               and not (len(toks) > 1 and _field_for(" ".join(toks[-2:]))):
                return _unknown_field_reply(topic)
        if ctx.get("top_field"):
            return (f"From your resume, your strongest fit is **{ctx['top_field']}**.\n\n"
                    "My honest advice: pick the field where (a) your existing skills overlap most, (b) you can show a "
                    "portfolio in 90 days, (c) the work itself doesn't bore you.\n\n"
                    f"Ask me for a **roadmap for {ctx['top_field']}** and I'll lay out the 90 days step by step — "
                    "or run **🧭 Careers** for the full 12-field radar and job matches.")
        return ("Let's find your direction — paste your resume and run **🧭 Careers**: I'll extract your skills, "
                "rank 12 fields by fit and list matching jobs.\n\nRule of thumb: best field = skills you already have × "
                "market demand × work you can do daily without hating it. Tell me your background (degree + what "
                "you've built) and I'll reason it with you.")

    # 12. roadmap / learning plans
    if _has(m, "roadmap", "study plan", "how to learn", "where to start", "90 day", "learning path",
            "syllabus", "how do i start", "how to become"):
        field = _field_for(m) or ctx.get("top_field")
        if field:
            return _roadmap(field)
        return ("Tell me the field and I'll give you the exact 90-day plan — e.g. \"roadmap for data science\", "
                "\"how to become a web developer\", \"learn devops\".\n\nOr run 🧭 Careers first so the plan follows "
                "*your* skill profile.")

    # 13. role questions ("is X good", "how to become X")
    role_field = _field_for(m)
    if role_field:
        return _role_card(role_field)

    # 14. bare skills question (covers shorthand like "python good?")
    sk_in = _skills_in(m)
    if sk_in and _has(m, "good", "scope", "learn", "useful", "demand", "which", "what", "jobs",
                        "future", "skill", "course", "worth", "kaisa", "kare", "kaise"):
        sk = sk_in[0]
        fields = [f for f, spec in FIELDS.items() if sk in spec["skills"]][:2]
        return (f"**{sk.title()}** — yes, worth it: it powers **{' and '.join(fields) if fields else 'several fields'}**.\n\n"
                f"Ladder that actually lands jobs: course → project with a metric using {sk} → resume bullet with proof "
                f"(\"Automated X with {sk}, saving Y hrs\"). Ask \"roadmap for {fields[0] if fields else sk}\" for the 90-day plan.")

    # 15. fresher / no experience
    if _has(m, "fresher", "no experience", "first job", "intern", "internship", "college student",
            "final year", "pass out"):
        return ("Fresher playbook:\n\n"
                "1. **Projects > certificates** — two demo-able projects beat ten course badges\n"
                "2. **Internships**: apply to 5/week on Internshala/LinkedIn; even short ones count\n"
                "3. **Resume**: one page, project-first layout, GitHub link with real commits\n"
                "4. **Referrals**: message 3 alumni/week with a genuine note, not \"refer me\"\n"
                "5. **Aptitude + basic DSA** — most mass recruiters filter on these first.\n\n"
                "Paste your resume in the Studio — I'll score it and show what recruiters will flag.")

    # 16. job applications
    if _has(m, "job", "jobs", "vacancy", "vacancies", "opening", "hiring", "apply", "application",
            "placement", "off campus", "offcampus", "linkedin", "naukri"):
        return ("Applying smart beats applying hard:\n\n"
                "1. **10 tailored applications/week** beats 100 spray-and-pray clicks\n"
                "2. Mirror each posting's keywords first — **🎯 Match a Job** verifies coverage\n"
                "3. Run **🧭 Careers & Jobs** after pasting your resume — listings ranked by skill overlap\n"
                "4. Track everything in a sheet (company, date, status, follow-up)\n"
                "5. **Referrals double your callback rate** — ask politely.\n\n"
                "Naukri, LinkedIn, Wellfound (startups) and direct career pages beat random portals.")

    # 17. platform help — generic, so AFTER all specific intents
    if _has(m, "what can you do", "features", "how does this work", "how to use", "guide",
            "help me", "how it works", "what is this", "about this website", "about truthlens", "help",
            "kya hai", "kya hota hai", "kaise use kare"):
        return FEATURES

    # 18. small talk
    if _has(m, "how are you", "how r u", "how's it going", "what's up") and len(m) < 30:
        return "Doing great — I've been reading resumes all day 😄. How can I help yours? Score a resume, match a job post, or practice interview answers?"

    # 19. long pasted content with no question → route it to the right tool
    if len(m.split()) > 25 and not _has(m, "who", "what", "how", "why", "when", "which", "is", "are",
                                        "can", "should", "kya", "kaise"):
        return ("That looks like content to analyze rather than a question 🙂\n\n"
                "• **Resume?** → paste it in the Studio (or open the .pdf/.docx) → Quality Check\n"
                "• **Job post?** → 🎯 Match a Job\n"
                "• **Something else** → ask it as a question (\"how do I…\", \"which is better…\") and I'll give a real answer.")

    return _fallback(message, ctx)
