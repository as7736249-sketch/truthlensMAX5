"""Parity test: JS engines (Node) vs Python engines — same inputs, same outputs.

Usage:  python tests/engine_parity.py    (needs node on PATH)
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.services import ats_templates, career_match, chatbot, cover_letter, interview, jd_match, resume_ai, resume_checker, resume_fixer, sentence_lab  # noqa

SAMPLES = {
    "sample": str(ROOT / "tests/fixtures/sample_resume.txt"),
    "ai_heavy": str(ROOT / "tests/fixtures/ai_heavy.txt"),
    "human": str(ROOT / "tests/fixtures/human.txt"),
}

NODE_SCRIPT = r"""
const ENG = require(process.argv[2]);
const fs = require("fs");
const ANSWERS = process.argv[4];
const BOT_CASES = JSON.parse(process.argv[5]);
const out = {};
for (const [name, path] of Object.entries(JSON.parse(process.argv[3]))) {
  const text = fs.readFileSync(path, "utf8");
  const q = ENG.checker.check(text, {});
  const a = ENG.resumeAI.analyze(text);
  const c = ENG.careers.matchFields(text);
  const jobs = ENG.careers.recommendJobs(text, c.top_fields);
  const f = ENG.fixer.fix(text);
  out[name] = {
    quality: q.ok ? q.score : null,
    grade: q.ok ? q.grade : null,
    issues: q.ok ? q.issues.length : null,
    ai: a.ok ? a.ai_probability : null,
    band: a.ok ? a.band : null,
    top_field: c.top_fields[0] ? c.top_fields[0].field : null,
    top_fit: c.top_fields[0] ? c.top_fields[0].fit : null,
    job_count: jobs.length,
    fix_changes: f.change_count,
    fix_first_rewrite: (f.changes.find(c => c.type === "rewrite") || {}).after || null,
  };
  const h = ENG.heatmap.analyze(text);
  out[name].hm = h.ok
    ? { avg: h.avg, flagged: h.stats.flagged, band: h.band,
        scores: h.sentences.map(sx => sx.score),
        changes: h.changes.map(c => [c.before, c.after, c.why.join("|"), c.applied]),
        humanized: h.humanized_text, note: h.honesty_note }
    : { err: h.error };
  if (name === "sample") {
    const A = JSON.parse(fs.readFileSync(ANSWERS, "utf8"));
    const JD = fs.readFileSync(ANSWERS.replace("interview_answers.json", "sample_jd.txt"), "utf8");
    const m = ENG.jdMatch.match(text, JD);
    out[name].jd = { score: m.score, matched: m.matched_skills, missing: m.missing_skills,
                     band: m.band, summary: m.tailor.summary_suggestion };
    const cl = ENG.coverLetter.generate(text, { jd: JD, company: "FinEdge" });
    out[name].cl = cl.ok ? { letter: cl.letter, placeholders: cl.placeholders,
                             checklist: cl.checklist, stats: cl.stats, meta: cl.meta,
                             note: cl.honesty_note } : { err: cl.error };
    out[name].ats = {};
    for (const tid of ENG.ats.TEMPLATE_IDS) {
      const r = ENG.ats.build(text, tid);
      out[name].ats[tid] = r.ok ? { rendered: r.rendered, sections_found: r.sections_found,
                                    sections_added: r.sections_added, verification: r.verification,
                                    fallback: r.fallback, words: r.words, note: r.note } : { err: r.error };
    }
    const g = ENG.interview.generate(text);
    const q1 = g.questions[1];
    const tech = g.questions.find(q => q.category.startsWith("Technical"));
    out[name].iv = {
      field: g.field, count: g.count, first_id: g.questions[0].id,
      strong: ENG.interview.score(q1.question, A.strong, g.skills, q1.category, 38).score,
      weak: ENG.interview.score(q1.question, A.weak, g.skills, q1.category).score,
      tech: ENG.interview.score(tech.question, A.tech, g.skills, tech.category).score,
    };
  }
}
out.__bot = {};
for (const c of BOT_CASES) out.__bot[c.q] = ENG.bot.reply(c.q, c.ctx);
console.log(JSON.stringify(out));
"""

fails = []
def ck(name, cond, extra=""):
    print(("  ✅ " if cond else "  ❌ ") + name + ("" if cond else f" — {extra}"))
    if not cond:
        fails.append(name)

BOT_CASES = [
    {"q": "hi", "ctx": {"name": "Demo User", "last_score": 78, "top_field": "Software Engineering"}},
    {"q": "hello there", "ctx": {}},
    {"q": "this resume is good?", "ctx": {"last_score": 78, "top_field": "Software Engineering"}},
    {"q": "what is my score", "ctx": {}},
    {"q": "translate this into natural english", "ctx": {}},
    {"q": "is python good for jobs?", "ctx": {}},
    {"q": "roadmap for data science", "ctx": {"top_field": "Software Engineering"}},
    {"q": "roadmap for cybersecurity", "ctx": {}},
    {"q": "how to become a teacher", "ctx": {}},
    {"q": "tell me interview tips", "ctx": {}},
    {"q": "how does the ai detector work", "ctx": {}},
    {"q": "video deepfake kaise check kare", "ctx": {}},
    {"q": "what can you do on this website", "ctx": {}},
    {"q": "who are you", "ctx": {}},
    {"q": "salary kitni mangni chahiye", "ctx": {}},
    {"q": "i am a fresher with no experience", "ctx": {}},
    {"q": "ats friendly resume kaise banaye", "ctx": {}},
    {"q": "which field is best for me", "ctx": {"top_field": "Data Science & AI"}},
    {"q": "tell me about machine learning demand", "ctx": {}},
    {"q": "bye", "ctx": {}},
    {"q": "thanks a lot", "ctx": {}},
    {"q": "how are you", "ctx": {}},
    {"q": "something completely unrelated like quantum physics", "ctx": {}},
    {"q": "what is the meaning of life", "ctx": {}},
    {"q": "what about gardening career?", "ctx": {}},
    {"q": "what about my career", "ctx": {}},
    {"q": "I got 42 - what does my score mean?", "ctx": {}},
    {"q": "score is 42, what do you think?", "ctx": {"last_score": 91}},
    {"q": "how can i get a job in google", "ctx": {}},
    {"q": "which course is best after 12th", "ctx": {}},
    {"q": "my name is rahul", "ctx": {}},
    {"q": "how to earn money online", "ctx": {}},
    {"q": "government job kaise milegi", "ctx": {}},
    {"q": "should i do mba or ms", "ctx": {}},
    {"q": "tell me a joke", "ctx": {}},
    {"q": "how do i improve english speaking", "ctx": {}},
    {"q": "what is the best laptop for coding", "ctx": {}},
    {"q": "can i upload a photo to check ai", "ctx": {}},
]

with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as fh:
    fh.write(NODE_SCRIPT)
    node_file = fh.name
try:
    js = json.loads(subprocess.run(
        ["node", node_file, str(ROOT / "demo/assets/engines.js"), json.dumps(SAMPLES),
         str(ROOT / "tests/fixtures/interview_answers.json"),
         json.dumps(BOT_CASES)],
        capture_output=True, text=True, check=True).stdout)
finally:
    os.unlink(node_file)

for name, path in SAMPLES.items():
    text = open(path).read()
    py_q = resume_checker.check(text, {})
    py_a = resume_ai.analyze(text)
    py_c = career_match.match_fields(text)
    with tempfile.TemporaryDirectory() as td:
        py_f = resume_fixer.fix_resume(text, td)
    py_fix_changes = py_f["change_count"]
    py_first_rewrite = next((c["after"] for c in py_f["changes"] if c["type"] == "rewrite"), None)

    j = js[name]
    print(f"\n== {name} ==")
    print(f"  py: quality={py_q.get('score')}({py_q.get('grade')}) issues={len(py_q.get('issues', []))} "
          f"ai={py_a.get('ai_probability')} field={py_c['top_fields'][0]['field'] if py_c['top_fields'] else None} "
          f"fix={py_fix_changes}")
    print(f"  js: quality={j['quality']}({j['grade']}) issues={j['issues']} ai={j['ai']} "
          f"field={j['top_field']} fix={j['fix_changes']}")

    ck(f"{name}: quality scores within ±2", py_q.get("score") is not None and j["quality"] is not None
       and abs(py_q["score"] - j["quality"]) <= 2, f"py={py_q.get('score')} js={j['quality']}")
    ck(f"{name}: same grade", py_q.get("grade") == j["grade"], f"py={py_q.get('grade')} js={j['grade']}")
    ck(f"{name}: issue count within ±3", abs(len(py_q.get("issues", [])) - j["issues"]) <= 3,
       f"py={len(py_q.get('issues', []))} js={j['issues']}")
    ck(f"{name}: AI probability within ±3", py_a.get("ai_probability") is not None and j["ai"] is not None
       and abs(py_a["ai_probability"] - j["ai"]) <= 3, f"py={py_a.get('ai_probability')} js={j['ai']}")
    py_field = py_c["top_fields"][0]["field"] if py_c["top_fields"] else None
    py_fit = py_c["top_fields"][0]["fit"] if py_c["top_fields"] else None
    ck(f"{name}: same top field", py_field == j["top_field"], f"py={py_field} js={j['top_field']}")
    ck(f"{name}: top-fit within ±2", (py_fit is None and j["top_fit"] is None) or
       (py_fit is not None and j["top_fit"] is not None and abs(py_fit - j["top_fit"]) <= 2),
       f"py={py_fit} js={j['top_fit']}")
    ck(f"{name}: fix change count within ±2", abs(py_fix_changes - j["fix_changes"]) <= 2,
       f"py={py_fix_changes} js={j['fix_changes']}")
    if py_first_rewrite:
        ck(f"{name}: first rewrite identical", py_first_rewrite.strip() == (j["fix_first_rewrite"] or "").strip(),
           f"py={py_first_rewrite!r} js={j['fix_first_rewrite']!r}")

    # — sentence heatmap strict parity ————————————————————
    py_h = sentence_lab.analyze_heatmap(text)
    j_h = j["hm"]
    if py_h["ok"]:
        ck(f"{name}: heatmap same sentence scores (byte-level)",
           [e["score"] for e in py_h["sentences"]] == j_h["scores"],
           f"py={[e['score'] for e in py_h['sentences']][:8]} js={j_h['scores'][:8]}")
        py_changes = [[c["before"], c["after"], "|".join(c["why"]), c["applied"]] for c in py_h["changes"]]
        same_changes = (len(py_changes) == len(j_h["changes"]) and
                        all(list(c[:3]) + [bool(c[3])] == pyc for c, pyc in zip(j_h["changes"], py_changes)))
        ck(f"{name}: heatmap same rewrite suggestions", same_changes,
           f"py={len(py_changes)} js={len(j_h['changes'])}")
        ck(f"{name}: heatmap humanized text identical",
           py_h["humanized_text"] == j_h["humanized"],
           f"len py={len(py_h['humanized_text'])} js={len(j_h['humanized'])}")
        ck(f"{name}: heatmap same band + avg",
           py_h["band"] == j_h["band"] and py_h["avg"] == j_h["avg"],
           f"py={py_h['avg']} js={j_h['avg']}")

vals = {k: js[k]["ai"] for k in SAMPLES}
ck("ordering human < sample < ai_heavy", vals["human"] < vals["sample"] < vals["ai_heavy"], str(vals))

# ---------------- interview engine parity ----------------
print("\n— interview engine —")
ANS = json.load(open(ROOT / "tests/fixtures/interview_answers.json"))
txt = open(SAMPLES["sample"]).read()
g = interview.generate_questions(txt)
q1 = g["questions"][1]
tech = next(q for q in g["questions"] if q["category"].startswith("Technical"))
py_iv = {
    "field": g["field"], "count": g["count"], "first_id": g["questions"][0]["id"],
    "strong": interview.score_answer(q1["question"], ANS["strong"], g["skills"], q1["category"], 38)["score"],
    "weak": interview.score_answer(q1["question"], ANS["weak"], g["skills"], q1["category"])["score"],
    "tech": interview.score_answer(tech["question"], ANS["tech"], g["skills"], tech["category"])["score"],
}
jv = js["sample"].get("iv", {})
ck("interview: same field/count/first question",
   py_iv["field"] == jv.get("field") and py_iv["count"] == jv.get("count")
   and py_iv["first_id"] == jv.get("first_id"),
   f"PY {py_iv['field']}/{py_iv['count']} vs JS {jv.get('field')}/{jv.get('count')}")
for k in ("strong", "weak", "tech"):
    ck(f"interview: {k} answer within ±2", abs(py_iv[k] - (jv.get(k) if jv.get(k) is not None else -99)) <= 2,
       f"PY {py_iv[k]} vs JS {jv.get(k)}")
ck("interview: ordering weak < tech < strong",
   py_iv["weak"] < py_iv["tech"] < py_iv["strong"],
   f"{py_iv['weak']} < {py_iv['tech']} < {py_iv['strong']}")

print("\n— jd match engine —")
jd_text = open(ROOT / "tests/fixtures/sample_jd.txt").read()
pm = jd_match.match(txt, jd_text)
jm = js["sample"].get("jd", {})
ck("jd: score within ±2", abs(pm["score"] - (jm.get("score") or -99)) <= 2,
   f"PY {pm['score']} vs JS {jm.get('score')}")
ck("jd: same band", pm["band"] == jm.get("band"), f"{pm['band']} vs {jm.get('band')}")
ck("jd: matched list identical", pm["matched_skills"] == jm.get("matched"),
   f"{pm['matched_skills'][:4]} vs {(jm.get('matched') or [])[:4]}")
ck("jd: missing list identical", pm["missing_skills"] == jm.get("missing"),
   f"{pm['missing_skills']} vs {jm.get('missing')}")
ck("jd: tailored summary identical", pm["tailor"]["summary_suggestion"] == jm.get("summary"),
   "summary mismatch")

print("\n— cover letter engine —")
pcl = cover_letter.generate(txt, jd_text, company="FinEdge")
jcl = js["sample"].get("cl", {})
ck("cl: letter byte-identical", pcl["letter"] == jcl.get("letter"),
   f"len py={len(pcl['letter'])} js={len(jcl.get('letter') or '')}")
ck("cl: placeholders identical", pcl["placeholders"] == jcl.get("placeholders"),
   f"py={pcl['placeholders']} js={jcl.get('placeholders')}")
ck("cl: checklist identical",
   json.dumps(pcl["checklist"], sort_keys=True) == json.dumps(jcl.get("checklist"), sort_keys=True),
   "checklist mismatch")
ck("cl: stats identical",
   json.dumps(pcl["stats"], sort_keys=True) == json.dumps(jcl.get("stats"), sort_keys=True),
   f"py={pcl['stats']} js={jcl.get('stats')}")
ck("cl: meta identical",
   json.dumps(pcl["meta"], sort_keys=True) == json.dumps(jcl.get("meta"), sort_keys=True),
   f"py={pcl['meta']} js={jcl.get('meta')}")
pcl2 = cover_letter.generate(txt)          # resume-only path
ck("cl: resume-only letter placeholders include name+company",
   "[Your Name]" in pcl2["placeholders"] and "[Company]" in pcl2["placeholders"],
   str(pcl2["placeholders"]))
ck("cl: too-short resume rejected honestly", not cover_letter.generate("tiny text here")["ok"], "")

print("\n— ats templates engine —")
jat = js["sample"].get("ats", {})
for tid in ats_templates.TEMPLATE_IDS:
    pat = ats_templates.build(txt, tid)
    jrow = jat.get(tid, {})
    pat_cmp = {k: pat[k] for k in ("rendered", "sections_found", "sections_added",
                                   "verification", "fallback", "words", "note")}
    ck(f"ats[{tid}]: byte-identical render + parse + verification",
       json.dumps(pat_cmp, sort_keys=True) == json.dumps(jrow, sort_keys=True),
       f"len py={len(pat['rendered'])} js={len((jrow.get('rendered') or ''))}")
ck("ats: verification passes on all templates (core sections machine-detectable)",
   all(ats_templates.build(txt, t)["verification"]["core_ok"] for t in ats_templates.TEMPLATE_IDS), "")
ck("ats: no-header resume falls back honestly",
   ats_templates.build("Ravi Kumar\nravi@example.com\nWorked five years as a delivery supervisor "
                       "managing a fleet of eight riders across Ludhiana city routes daily, "
                       "training new hires on the app and closing the monthly fuel tally "
                       "without a single mismatch.", "classic")["fallback"]
   .startswith("No section headings"), "")

print("\n— chatbot brain —")
bot_ok = 0
for c in BOT_CASES:
    py_a = chatbot._local(c["q"], c["ctx"])
    js_a = js["__bot"][c["q"]]
    if py_a == js_a:
        bot_ok += 1
    else:
        ck(f"bot: identical answer for {c['q']!r}", False,
           f"PY={py_a[:80]!r} JS={js_a[:80]!r}")
ck(f"bot: {bot_ok}/{len(BOT_CASES)} answers byte-identical", bot_ok == len(BOT_CASES),
   f"{bot_ok} vs {len(BOT_CASES)}")
distinct = len({chatbot._local(c['q'], c['ctx']) for c in BOT_CASES})
ck("bot: answers are diverse (≥18 distinct of 24)", distinct >= 18, f"distinct={distinct}")
ck("bot: no answer repeats the old canned fallback",
   "My sharpest skills are" not in json.dumps({c['q']: chatbot._local(c['q'], c['ctx']) for c in BOT_CASES}))

print("\n" + ("🎉 ENGINE PARITY: ALL PASS" if not fails else f"❌ {len(fails)} FAILURES: {fails}"))
sys.exit(0 if not fails else 1)
