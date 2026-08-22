"""Exhaustive end-to-end test battery for TruthLens AI.

Usage:
    pip install -r requirements.txt && pip install requests
    python run.py                 # terminal 1 (server on :5000)
    python tests/full_test.py     # terminal 2
"""
import io
import json
import os
import pathlib
import subprocess
import sys
import time

import requests

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIX = ROOT / "tests" / "fixtures"
ANSWERS = json.loads((FIX / "interview_answers.json").read_text())
BASE = "http://localhost:5000"
fails = []


def check(name, cond, extra=""):
    mark = "✅" if cond else "❌"
    print(f"  {mark} {name}" + (f" — {extra}" if extra and not cond else ""))
    if not cond:
        fails.append(f"{name}: {extra}")


print("\n=== 1. PUBLIC PAGES ===")
for path in ["/", "/login", "/register", "/tools/resume", "/tools/video"]:
    r = requests.get(BASE + path)
    check(f"GET {path} → 200", r.status_code == 200, f"got {r.status_code}")

print("\n=== 2. AUTH GUARDS ===")
r = requests.get(BASE + "/dashboard", allow_redirects=False)
check("anon /dashboard redirects to login", r.status_code in (301, 302))
r = requests.get(BASE + "/admin/", allow_redirects=False)
check("anon /admin redirects to login", r.status_code in (301, 302))

print("\n=== 3. AUTH FLOWS ===")
s = requests.Session()
TEST_EMAIL = f"pytest-{int(time.time())}@truthlens.ai"
r = s.post(BASE + "/register", data={"name": "Bad", "email": "not-an-email",
                                     "password": "password123", "confirm": "password123"})
check("register rejects bad email", b"valid name and email" in r.content)
r = s.post(BASE + "/register", data={"name": "Shorty", "email": "short@test.com",
                                     "password": "short", "confirm": "short"})
check("register rejects short password", b"at least 8" in r.content)
r = s.post(BASE + "/register", data={"name": "Mismatch", "email": "mis@test.com",
                                     "password": "password1", "confirm": "password2"})
check("register rejects password mismatch", b"do not match" in r.content)
r = s.post(BASE + "/register", data={"name": "Py Test", "email": TEST_EMAIL,
                                     "password": "password123", "confirm": "password123"},
           allow_redirects=False)
check("register success redirects", r.status_code in (301, 302))
r = s.get(BASE + "/dashboard")
check("new user sees dashboard", r.status_code == 200 and b"trajectory" in r.content)
r = s.get(BASE + "/logout", allow_redirects=False)
check("logout redirects", r.status_code in (301, 302))
r = s.post(BASE + "/login", data={"email": TEST_EMAIL, "password": "wrongpass"})
check("login rejects wrong password", b"Invalid email or password" in r.content)
r = s.post(BASE + "/login", data={"email": TEST_EMAIL,
                                  "password": "password123"}, allow_redirects=False)
check("login success redirects", r.status_code in (301, 302))
s2 = requests.Session()  # fresh, logged-out session
r = s2.post(BASE + "/register", data={"name": "Dup", "email": TEST_EMAIL,
                                      "password": "password123", "confirm": "password123"})
check("register rejects duplicate email", b"already registered" in r.content)

print("\n=== 4. RESUME PIPELINE × 3 FILE TYPES ===")
resume_text = (FIX / "sample_resume.txt").read_text()
files = {
    "txt": ("sample_resume.txt", resume_text.encode(), "text/plain"),
    "docx": ("sample_resume.docx", (ROOT / "samples/sample_resume.docx").read_bytes(),
             "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "pdf": ("sample_resume.pdf", (ROOT / "samples/sample_resume.pdf").read_bytes(), "application/pdf"),
}
s = requests.Session()
s.post(BASE + "/login", data={"email": "demo@truthlens.ai", "password": "Demo@12345"})

for kind, (fname, blob, mime) in files.items():
    r = s.post(BASE + "/api/upload", files={"file": (fname, io.BytesIO(blob), mime)},
               data={"kind": "resume"})
    ok = r.status_code == 200 and r.json().get("ok")
    check(f"upload {kind}", ok, r.text[:200])
    if not ok:
        continue
    uid = r.json()["upload_id"]
    check(f"  {kind} extracted words > 100", r.json()["word_count"] > 100,
          f"got {r.json().get('word_count')}")

    q = s.post(BASE + "/api/resume/check", json={"upload_id": uid}).json()
    check(f"  {kind} quality ok, score sane", q.get("ok") and 0 <= q["score"] <= 100, json.dumps(q)[:150])
    a = s.post(BASE + "/api/resume/ai", json={"upload_id": uid}).json()
    check(f"  {kind} ai-detect ok", a.get("ok") and 0 <= a["ai_probability"] <= 100, json.dumps(a)[:150])
    c = s.post(BASE + "/api/careers", json={"upload_id": uid}).json()
    check(f"  {kind} careers ok, ≥1 field, jobs>0",
          c.get("ok") and len(c.get("top_fields", [])) >= 1 and len(c.get("jobs", [])) > 0,
          json.dumps(c)[:150])
    f = s.post(BASE + "/api/resume/fix", json={"upload_id": uid}).json()
    check(f"  {kind} fixer ok", f.get("ok"), json.dumps(f)[:150])
    if f.get("ok"):
        sb, sa = f.get("score_before"), f.get("score_after")
        check(f"  {kind} fixer returns before/after score delta",
              sb and sa and 0 <= sb["score"] <= 100 and sa["score"] >= sb["score"],
              json.dumps(f.get("score_before")) + " / " + json.dumps(f.get("score_after")))
        check(f"  {kind} fixer includes readable preview",
              len(f.get("corrected_preview", "")) > 200)
        d1 = s.get(BASE + f["download_docx"])
        d2 = s.get(BASE + f["download_pdf"])
        check(f"  {kind} docx downloads (PK zip)",
              d1.status_code == 200 and d1.content[:2] == b"PK", f"{d1.status_code}")
        check(f"  {kind} pdf downloads (%PDF)",
              d2.status_code == 200 and d2.content[:4] == b"%PDF", f"{d2.status_code}")
    rp = s.post(BASE + "/api/report", json={"upload_id": uid}).json()
    check(f"  {kind} report ok", rp.get("ok"), json.dumps(rp)[:150])
    if rp.get("ok"):
        d3 = s.get(BASE + rp["url"])
        check(f"  {kind} report pdf valid", d3.status_code == 200 and d3.content[:4] == b"%PDF")

print("\n=== 4.5 INTERVIEW PREP ===")
r = s.post(BASE + "/api/upload", files={"file": ("sample_resume.txt", resume_text.encode(), "text/plain")},
           data={"kind": "resume"})
iv_uid = r.json()["upload_id"]

f = s.get(BASE + "/api/interview/fields").json()
check("interview: fields list ≥ 10", f.get("ok") and len(f.get("fields", [])) >= 10, json.dumps(f)[:120])

g = s.post(BASE + "/api/interview/questions", json={"upload_id": iv_uid}).json()
check("interview: questions ok, 12 items", g.get("ok") and len(g.get("questions", [])) == 12,
      json.dumps(g)[:150])
if g.get("ok"):
    cats = {q["category"] for q in g["questions"]}
    check("interview: categories mixed", any(c == "Behavioral" for c in cats)
          and any(c.startswith("Technical") for c in cats), str(cats))
    check("interview: first is resume opener", g["questions"][0]["id"] == "q-resume")
    check("interview: personalized with resume skills",
          any(any(sk in q["question"].lower() for sk in g.get("skills", [])) for q in g["questions"]))
    check("interview: every question has tip + model",
          all(q.get("tip") and q.get("model") for q in g["questions"]))

g2 = s.post(BASE + "/api/interview/questions", json={"text": "too short text"})
check("interview: rejects tiny text", g2.status_code == 400)

q1 = g["questions"][1]
strong_ans = ANSWERS["strong"]
weak_ans = ANSWERS["weak"]
r_s = s.post(BASE + "/api/interview/score", json={
    "question": q1["question"], "category": q1["category"], "answer": strong_ans,
    "skills": g.get("skills", []), "duration_sec": 38}).json()
r_w = s.post(BASE + "/api/interview/score", json={
    "question": q1["question"], "category": q1["category"], "answer": weak_ans,
    "skills": g.get("skills", [])}).json()
check("interview: strong scores high", r_s.get("ok") and r_s["score"] >= 75, json.dumps(r_s)[:150])
check("interview: weak scores low", r_w.get("ok") and r_w["score"] <= 35, json.dumps(r_w)[:150])
check("interview: strong > weak", r_s.get("score", 0) > r_w.get("score", 100))
check("interview: 5 sub-scores present", r_s.get("ok") and
      all(k in r_s["parts"] for k in ("structure", "delivery", "confidence", "completeness", "relevance")))
check("interview: STAR checklist for behavioral", r_s.get("ok") and r_s.get("star")
      and all(k in r_s["star"] for k in ("Situation", "Task", "Action", "Result")))
check("interview: pace scored from duration", r_s.get("ok") and r_s.get("pace")
      and r_s["pace"]["wpm"] > 0, json.dumps(r_s.get("pace")))
check("interview: feedback non-empty", r_s.get("ok") and len(r_s.get("feedback", [])) >= 1)
r_short = s.post(BASE + "/api/interview/score", json={"question": "q", "answer": "idk stuff"})
check("interview: too-short answer rejected", r_short.status_code == 400)

check("interview: page loads (auth'd)", s.get(BASE + "/tools/interview").status_code == 200)
anon = requests.Session()
r_an = anon.get(BASE + "/tools/interview", allow_redirects=False)
check("interview: page guarded for anon", r_an.status_code in (301, 302))

h2 = s.get(BASE + "/api/history").json()
check("interview: saved to history", "interview" in h2.get("kinds", []),
      str(h2.get("kinds", []))[-120:])

print("\n=== 4.6 JD MATCH & TAILORING ===")
jd_text = (FIX / "sample_jd.txt").read_text()
chef_jd = (FIX / "jd_irrelevant.txt").read_text()

m = s.post(BASE + "/api/jd/match", json={"upload_id": iv_uid, "jd": jd_text}).json()
check("jd: match ok with score", m.get("ok") and 0 <= m.get("score", -1) <= 100, json.dumps(m)[:150])
check("jd: band Competitive-or-better for matching JD", m.get("score", 0) >= 58,
      f"score={m.get('score')}")
check("jd: matched skills ≥6", len(m.get("matched_skills", [])) >= 6, str(m.get("matched_skills"))[:120])
check("jd: missing skills detected", len(m.get("missing_skills", [])) >= 1, str(m.get("missing_skills")))
check("jd: sub-score parts present", m.get("ok") and
      all(k in m["parts"] for k in ("skill_coverage", "keyword_coverage", "field_alignment", "seniority")))
check("jd: keyword gaps listed", isinstance(m.get("keywords_missing"), list))
check("jd: seniority note mentions years", "years" in m.get("seniority_note", ""), m.get("seniority_note", "")[:80])
t = m.get("tailor", {})
check("jd: tailored summary present", bool(t.get("summary_suggestion")))
check("jd: weave suggestions typed", all(w.get("kind") in ("strengthen", "add-if-true")
      for w in t.get("weave", [])) and len(t.get("weave", [])) >= 3)
check("jd: honesty note present", "never add skills" in t.get("honesty_note", "").lower()
      or "can't demonstrate" in t.get("honesty_note", "").lower())

m2 = s.post(BASE + "/api/jd/match", json={"upload_id": iv_uid, "jd": chef_jd}).json()
check("jd: irrelevant JD scores much lower", m2.get("ok") and m2["score"] < m["score"] - 30,
      f"good={m['score']} chef={m2.get('score')}")

bad = s.post(BASE + "/api/jd/match", json={"upload_id": iv_uid, "jd": "python dev wanted"})
check("jd: tiny JD rejected", bad.status_code == 400)

h3 = s.get(BASE + "/api/history").json()
check("jd: saved to history", "jd_match" in h3.get("kinds", []), str(h3.get("kinds", []))[-120:])

print("\n=== 4.7 SENTENCE HEATMAP + HUMANIZER ===")
ai_txt = open(ROOT / "tests/fixtures/ai_heavy.txt").read()
r = s.post(BASE + "/api/resume/heatmap", json={"text": ai_txt})
hm = r.json()
check("heatmap: raw text works + shape", hm.get("ok") and hm.get("sentences") and hm.get("stats"), r.text[:150])
check("heatmap: AI-heavy text flagged (band + flagged count)",
      hm["stats"]["flagged"] >= 3 and hm["avg"] >= 40, f"avg={hm.get('avg')} flagged={hm.get('stats',{}).get('flagged')}")
check("heatmap: cues name the reason (stock phrase/filler)",
      any(c["kind"] in ("stock", "filler") for e in hm["sentences"] for c in e["cues"]))
check("heatmap: humanizer produced changes + humanized text",
      len(hm["changes"]) >= 1 and len(hm["humanized_text"]) > 100 and hm["applied_count"] >= 2,
      f"changes={len(hm['changes'])} applied={hm.get('applied_count')}")
check("heatmap: honesty note (no detector-gaming promises)",
      "never" in hm["honesty_note"] and "truthfully" in hm["honesty_note"])
hu_txt = open(ROOT / "tests/fixtures/human.txt").read()
r2 = s.post(BASE + "/api/resume/heatmap", json={"text": hu_txt})
hm2 = r2.json()
check("heatmap: human text stays mostly clean", hm2["avg"] < hm["avg"] and hm2["stats"]["clean_pct"] >= 70,
      f"human avg={hm2['avg']} ai avg={hm['avg']}")
r = s.post(BASE + "/api/upload", files={"file": ("hm.txt", ai_txt.encode(), "text/plain")}, data={"kind": "resume"})
r = s.post(BASE + "/api/resume/heatmap", json={"upload_id": r.json()["upload_id"]})
check("heatmap: upload token path works", r.json().get("ok") is True)
r = s.post(BASE + "/api/resume/heatmap", json={"text": "hi"})
check("heatmap: too-short text → friendly 404", r.status_code == 404)
r = s.post(BASE + "/api/resume/heatmap", json={"text": hm["humanized_text"]})
check("heatmap: re-scan of humanized text works + LOWER avg",
      r.json().get("ok") and r.json()["avg"] <= hm["avg"], f"{r.json().get('avg')} vs {hm['avg']}")
# btnJD regression: the missing .tool-btn#btnJD element must exist on the page
pg = s.get(BASE + "/tools/resume").text
check("regression: btnJD button element EXISTS (was silently killing JD wiring)", 'id="btnJD"' in pg)
check("heatmap engine button on studio page", 'id="btnHeat"' in pg and "Humanizer" in pg)

print("\n=== 4.8 COVER LETTER GENERATOR ===")
jd_txt = open(ROOT / "tests/fixtures/sample_jd.txt").read()
res_txt = open(ROOT / "tests/fixtures/sample_resume.txt").read()
r = s.post(BASE + "/api/resume/coverletter", json={})
check("cover letter: empty request → friendly 404", r.status_code == 404)
r = s.post(BASE + "/api/resume/coverletter", json={"text": res_txt, "jd": jd_txt, "company": "FinEdge"})
cl = r.json()
check("cover letter: raw text + JD → 200 with letter", r.status_code == 200 and cl.get("ok") and cl.get("letter"))
check("cover letter: tailored to JD (jd_tailored + JD terms woven in)",
      cl["stats"]["jd_tailored"] and cl["meta"]["role"] == "Software Engineer", str(cl["meta"]))
check("cover letter: REAL facts only — resume numbers pulled in",
      "35%" in cl["letter"] and cl["stats"]["facts_used"] >= 1, f"facts={cl['stats']['facts_used']}")
check("cover letter: company override respected, no invented employer names",
      "FinEdge" in cl["letter"] and "[Company]" not in cl["letter"])
check("cover letter: fill-checklist explains every [bracket] honestly",
      cl["checklist"] and all(c["placeholder"] in cl["letter"] for c in cl["checklist"])
      and all(c["why"] for c in cl["checklist"]))
check("cover letter: honesty note (truth or delete)",
      "true" in cl["honesty_note"] and "Nothing" in cl["honesty_note"] or "nothing" in cl["honesty_note"])
r = s.post(BASE + "/api/resume/coverletter", json={"text": res_txt})
cl2 = r.json()
check("cover letter: resume-only path → placeholders for name+company",
      cl2.get("ok") and "[Company]" in cl2["placeholders"] and "[Your Name]" in cl2["placeholders"])
check("cover letter: un-tailored badge state (jd_used false)", cl2["stats"]["jd_tailored"] is False)
r = s.post(BASE + "/api/upload", files={"file": ("cl.txt", res_txt.encode(), "text/plain")}, data={"kind": "resume"})
r = s.post(BASE + "/api/resume/coverletter", json={"upload_id": r.json()["upload_id"], "jd": jd_txt})
check("cover letter: upload token path works", r.status_code == 200 and r.json().get("ok"))
check("cover letter: studio page has button + panel + wiring",
      'id="btnCL"' in pg and 'id="resCL"' in pg and "/api/resume/coverletter" in pg and 'id="clChecklist"' in pg)

print("\n=== 4.9 ATS RESUME TEMPLATES ===")
r = s.post(BASE + "/api/resume/ats", json={})
check("ats: empty request → friendly 404", r.status_code == 404)
r = s.post(BASE + "/api/resume/ats", json={"text": res_txt, "template": "classic"})
at = r.json()
check("ats: raw text + classic → 200", r.status_code == 200 and at.get("ok"), r.text[:150])
check("ats: name + all canonical sections detected",
      at["name"] == "Aarav Sharma" and
      set(at["sections_found"]) >= {"summary", "experience", "education", "skills", "projects"},
      str(at["sections_found"]))
check("ats: verification proves machine-parseable",
      at["verification"]["core_ok"] and "Verified machine-parseable" in at["verification"]["message"])
check("ats: canonical layout (name first, UPPER headings)",
      at["rendered"].startswith("AARAV SHARMA") and "\nSUMMARY\n" in at["rendered"])
r = s.post(BASE + "/api/resume/ats", json={"text": res_txt, "template": "fresher"})
fr = r.json()
i_edu, i_exp = fr["rendered"].find("\nEducation\n"), fr["rendered"].find("\nExperience\n")
check("ats: fresher puts education BEFORE experience", 0 <= i_edu < i_exp, f"{i_edu} vs {i_exp}")
r = s.post(BASE + "/api/resume/ats", json={"text": res_txt, "template": "compact"})
cp = r.json()
skill_block = cp["rendered"].split("SKILLS\n")[1].split("\n\n")[0] if "SKILLS\n" in cp["rendered"] else "\n"
check("ats: compact keeps skills to ONE inline line (no bullets)", "\n" not in skill_block.strip("\n")
      and "python" in skill_block, skill_block[:80])
check("ats: templates truly differ (classic ≠ fresher ≠ compact)",
      at["rendered"] != fr["rendered"] and fr["rendered"] != cp["rendered"] and at["rendered"] != cp["rendered"])
check("ats: honesty note (rearranged, never invented)", "never invent" in at["note"] and "single column" in at["note"])
check("ats: exports advertised", bool(at.get("download_docx") and at.get("download_pdf")))
gd = s.get(BASE + at["download_docx"])
gp = s.get(BASE + at["download_pdf"])
check("ats: downloads serve REAL DOCX + PDF bytes",
      gd.status_code == 200 and gd.content[:2] == b"PK" and gp.status_code == 200 and gp.content[:4] == b"%PDF")
bad = s.post(BASE + "/api/resume/ats", json={"text": res_txt, "template": "rainbow"})
check("ats: unknown template → honest error", bad.json().get("error", "").startswith("Unknown template"))
lean = ("Meena Kaur\nmeena@example.com\nSeven years running the front desk at Hotel Grand "
        "Ludhiana, handling check-ins, billing complaints and night-audit tallying with "
        "zero escalation during festival season.")
r = s.post(BASE + "/api/resume/ats", json={"text": lean, "template": "classic"})
lrow = r.json()
check("ats: no-header resume → honest fallback + core scaffolds",
      lrow["fallback"].startswith("No section headings") and
      {"summary", "education", "skills"} <= set(lrow["sections_added"]),
      str(lrow.get("sections_added")))
check("ats: studio page wired (button + panel + route)",
      'id="btnATS"' in pg and 'id="resATS"' in pg and "/api/resume/ats" in pg and 'id="atsCards"' in pg)

print("\n=== 4.10 EXPERIENCE PACK (feature hub · translator · deep links · messenger) ===")
land = s.get(BASE + "/").text
check("hub: 12 separate feature buttons on landing",
      'id="featuresHub"' in land and land.count('class="hub-card"') == 12, str(land.count('class="hub-card"')))
check("hub: every studio card deep-links to its own anchor (#jd / #ats / #cl …)",
      "#jd" in land and "#ats" in land and "#cl" in land and "#heat" in land and "#check" in land)
check("translator: switcher in nav with हिंदी + ਪੰਜਾਬੀ", 'id="langSelect"' in land and "हिंदी" in land and "ਪੰਜਾਬੀ" in land)
check("translator: hero carries i18n hook", 'data-i18n="hero.title"' in land)
mj = s.get(BASE + "/static/js/main.js").text
check("translator engine served with hi + pa dictionaries",
      "TL_I18N" in mj and "क्वालिटी" in mj and "ਕਰੀਅਰ" in mj and "data-i18n" in mj)
check("voice messenger widget complete (mic + tts + wave + typing)", 'id="chat-mic"' in pg
      and 'id="chat-tts"' in pg and 'id="voice-wave"' in pg and "typing-host" in mj)
check("messenger timestamps in shared widget", "msg-time" in mj)
check("studio: deep-link flash handler + translated tool buttons",
      "flash-pulse" in pg and 'data-i18n="tb.jd.b"' in pg and 'id="langSelect"' in pg)
check("REGRESSION: async handlers capture currentTarget BEFORE await (the dead-click bug)",
      "busy(e.currentTarget" not in pg and pg.count("busy(TLB") >= 20)
check("safety net: unhandledrejection surfaces failures as toasts", "unhandledrejection" in mj)
r = s.get(BASE + "/api/status")
st = r.json()
check("AI status endpoint: honest local-heuristics report",
      r.status_code == 200 and st.get("engine_mode") == "local-heuristics"
      and len(st.get("engines_online", [])) == 11, r.text[:150])
check("AI status: key state stated plainly (no fake 'missing key')",
      "none is needed" in st["key_note"] or "not depend" in st["key_note"])
check("studio shows the AI status chip", 'id="aiStatusChip"' in pg)

print("\n=== 5. UPLOAD ERROR PATHS ===")
r = s.post(BASE + "/api/upload", files={"file": ("evil.exe", io.BytesIO(b"MZ" * 100), "application/x-msdownload")})
check("rejects .exe upload", r.status_code == 400)
r = s.post(BASE + "/api/upload", files={"file": ("tiny.txt", io.BytesIO(b"hi there"), "text/plain")})
check("rejects near-empty file", r.status_code == 400)
r = s.post(BASE + "/api/resume/check", json={"upload_id": "doesnotexist123"})
check("unknown upload_id → 404 json", r.status_code == 404)
r = s.post(BASE + "/api/upload", data={"kind": "resume"})
check("no file attached → 400", r.status_code == 400)

print("\n=== 6. VIDEO PIPELINE ===")
subprocess.run([sys.executable, "-c", """
import cv2, numpy as np
w = cv2.VideoWriter('/tmp/t2.mp4', cv2.VideoWriter_fourcc(*'mp4v'), 24, (320,240))
rng = np.random.default_rng(3)
for i in range(72):
    f = (rng.random((240,320,3))*70+80).astype('uint8')
    cv2.circle(f, (160, 120), 40, (170,150,130), -1)
    w.write(f)
w.release()
"""], check=True)
r = s.post(BASE + "/api/upload", files={"file": ("t2.mp4", open("/tmp/t2.mp4", "rb"), "video/mp4")})
vj = r.json()
check("video upload returns task", vj.get("ok") and vj.get("task_id"), r.text[:200])
task_id = vj.get("task_id", "")
final = None
for _ in range(40):
    st = s.get(BASE + f"/api/video/{task_id}").json()
    if st.get("status") in ("done", "error"):
        final = st
        break
    time.sleep(0.8)
check("video task completes", final is not None and final["status"] == "done",
      json.dumps(final)[:200] if final else "timeout")
if final and final.get("result"):
    res = final["result"]
    check("video result has probability + 4 signals + timeline",
          0 <= res["ai_probability"] <= 100 and len(res["signals"]) == 4 and len(res["timeline"]) > 10)
    check("uniformity explanation matches measurement (no false 'suspicious' on grainy footage)",
          not (res["signals"][0]["score"] >= 55 and "sharp, grainy" in res["signals"][0]["detail"]))

# anonymous video upload (the user path without login)
anon_v = requests.Session()
subprocess.run([sys.executable, "-c", """
import cv2, numpy as np
w = cv2.VideoWriter('/tmp/t3.mp4', cv2.VideoWriter_fourcc(*'mp4v'), 24, (320,240))
rng = np.random.default_rng(5)
for i in range(72):
    f = (rng.random((240,320,3))*70+80).astype('uint8')
    cv2.circle(f, (160, 120), 40, (170,150,130), -1)
    w.write(f)
w.release()
"""], check=True)
r = anon_v.post(BASE + "/api/upload", files={"file": ("clip.mp4", open("/tmp/t3.mp4", "rb"), "video/mp4")})
check("anonymous video upload works", r.status_code == 200 and r.json().get("ok"))
tid = r.json().get("task_id", "")
done = None
for _ in range(40):
    st = anon_v.get(BASE + f"/api/video/{tid}").json()
    if st.get("status") in ("done", "error"):
        done = st
        break
    time.sleep(0.8)
check("anonymous scan completes with probability",
      done is not None and done["status"] == "done" and 0 <= done["result"]["ai_probability"] <= 100)

# undecodable video → clear task error, not silence
r = anon_v.post(BASE + "/api/upload", files={"file": ("broken.mp4", io.BytesIO(os.urandom(30000)), "video/mp4")})
gid = r.json().get("task_id", "")
gerr = None
for _ in range(20):
    st = anon_v.get(BASE + f"/api/video/{gid}").json()
    if st.get("status") in ("done", "error"):
        gerr = st
        break
    time.sleep(0.5)
check("undecodable video → task error with reason",
      gerr is not None and gerr["status"] == "error" and "decode" in (gerr.get("error") or "").lower(),
      json.dumps(gerr)[:150] if gerr else "timeout")

r = s.post(BASE + "/api/upload", files={"file": ("clip.gif", io.BytesIO(b"GIF89a" * 50), "image/gif")})
check("rejects .gif as video", r.status_code == 400)
r = s.post(BASE + "/api/upload", files={"file": ("bad.mp4", io.BytesIO(b"not really a video" * 10), "video/mp4")})
bad_task = r.json().get("task_id")
if bad_task:
    for _ in range(20):
        st = s.get(BASE + f"/api/video/{bad_task}").json()
        if st.get("status") in ("done", "error"):
            break
        time.sleep(0.5)
    check("corrupt video → graceful error status", st.get("status") == "error", json.dumps(st)[:150])
r = s.get(BASE + "/api/video/unknowntask")
check("unknown video task → 404", r.status_code == 404)

# ---------------- bugfix round 2: photo (image) pipeline ----------------
subprocess.run([sys.executable, "-c", """
import cv2, numpy as np
yy, xx = np.mgrid[0:240, 0:320]
smooth = (np.sin(xx/45)+np.cos(yy/60)+2)/4*255
cv2.imwrite('/tmp/tl_img.png', smooth.astype('uint8'))
"""], check=True)
r = s.post(BASE + "/api/upload", files={"file": ("photo.png", open("/tmp/tl_img.png", "rb"), "image/png")})
ij = r.json()
check("photo upload accepted as image task", ij.get("ok") and ij.get("kind") == "image" and ij.get("task_id"), r.text[:150])
itid = ij.get("task_id", "")
ifinal = None
for _ in range(20):
    st = s.get(BASE + f"/api/video/{itid}").json()
    if st.get("status") in ("done", "error"):
        ifinal = st
        break
    time.sleep(0.5)
check("image scan completes with media=image + probability",
      ifinal is not None and ifinal["status"] == "done"
      and ifinal["result"].get("media") == "image"
      and 0 <= ifinal["result"]["ai_probability"] <= 100,
      json.dumps(ifinal)[:200] if ifinal else "timeout")
if ifinal and ifinal.get("result"):
    check("smooth synthetic image flagged higher than noise-floor threshold",
          ifinal["result"]["ai_probability"] >= 60, str(ifinal["result"]["ai_probability"]))
r = s.post(BASE + "/api/upload", files={"file": ("fake.jpg", io.BytesIO(b"not an image" * 5), "image/jpeg")})
ftid = r.json().get("task_id", "")
ferr = None
for _ in range(20):
    st = s.get(BASE + f"/api/video/{ftid}").json()
    if st.get("status") in ("done", "error"):
        ferr = st
        break
    time.sleep(0.5)
check("corrupt image → clear decode error", ferr is not None and ferr["status"] == "error"
      and "decode" in (ferr.get("error") or "").lower(), json.dumps(ferr)[:150] if ferr else "timeout")

# ---------------- bugfix round 2: raw text + editable fixer ----------------
txt = open(ROOT / "tests/fixtures/sample_resume.txt").read()
r = s.post(BASE + "/api/resume/check", json={"text": txt})
check("resume/check accepts RAW TEXT (no upload token)", r.status_code == 200 and r.json().get("ok"), r.text[:150])
r = s.post(BASE + "/api/resume/ai", json={"text": txt})
check("resume/ai accepts RAW TEXT", r.status_code == 200 and r.json().get("ok"), r.text[:150])
r = s.post(BASE + "/api/resume/check", json={"text": "tiny"})
check("raw text too short → friendly 404", r.status_code == 404 and "paste" in r.json().get("error", "").lower())
r = s.post(BASE + "/api/upload", files={"file": ("fx.txt", txt.encode(), "text/plain")}, data={"kind": "resume"})
fix_uid = r.json()["upload_id"]
r = s.post(BASE + "/api/resume/fix", json={"upload_id": fix_uid})
fj = r.json()
check("fixer puts corrected_text on the wire (editable output)",
      fj.get("ok") and len(fj.get("corrected_text", "")) > 100, json.dumps(fj)[:150])
r = s.post(BASE + "/api/resume/check", json={"text": fj.get("corrected_text", txt) + " Additional quantified achievement line."})
check("edited corrected text can be RE-SCORED", r.status_code == 200 and r.json().get("score") is not None)

r = s.get(BASE + "/tools/resume")
pg = r.text
check("quality panel offers one-click AUTO-REGENERATE", "btnRegen" in pg and "Auto-Regenerate" in pg)
check("studio offers paste-text path (no-file users)", "btnPaste" in pg and "pasteText" in pg)
check("fixer corrected resume is an editable textarea", 'id="fixEdit"' in pg)

print("\n=== 7. CHAT + HISTORY ===")
r = s.post(BASE + "/api/chat", json={"message": "hello"})
j = r.json()
check("chat greets", j.get("ok") and len(j["reply"]) > 10, json.dumps(j)[:150])
r = s.post(BASE + "/api/chat", json={"message": "How do I improve my resume score?"})
check("chat resume advice mentions score", "score" in r.json()["reply"].lower())
r = s.post(BASE + "/api/chat", json={"message": ""})
check("chat rejects empty message", r.status_code == 400)
r = s.post(BASE + "/api/chat", json={"message": "x" * 2500})
check("chat rejects >2000 chars", r.status_code == 400)
r = s.get(BASE + "/api/chat/history")
check("chat history returns messages", r.json().get("ok") and len(r.json()["messages"]) >= 4)

# the user's bug: same canned reply for everything + "hi" matching inside words
battery = [
    ("is this machine learning course worth it?", "course|worth|machine learning"),
    ("translate this into natural english please", "fixer|interview prep"),
    ("roadmap for cybersecurity", "90-day"),
    ("what about kubernetes stuff — good for career?", "kubernetes"),
    ("what about gardening — a good career?", "gardening"),
    # round 2: realistic off-playbook questions must get their OWN answers
    ("how can i get a job in google", "DSA|product-company|roadmap"),
    ("which course is best after 12th", "stream|Computer Science|degree"),
    ("my name is rahul", "Rahul"),
    ("how to earn money online", "freelanc|internship|stipend"),
    ("government job kaise milegi", "UPSC|SSC|previous-year"),
    ("should i do mba or ms", "Masters|MBA|MS abroad"),
    ("how do i improve english speaking", "speak|shadow|english"),
    ("tell me a joke", "interviewer|developer|resume"),
    ("how do i check if a photo is ai generated", "photo|jpg|png|media lab"),
    ("can i upload a photo to the video detector", "photo|jpg|png"),
]
replies = []
for q, expect in battery:
    rr = s.post(BASE + "/api/chat", json={"message": q}).json()["reply"]
    replies.append(rr)
    import re as _re
    check(f"bot answers {q[:34]!r} on-topic", _re.search(expect, rr, _re.I), rr[:90])
check("15 different questions → ≥12 different answers",
      len(set(replies)) >= 12, f"only {len(set(replies))} distinct")
check("fallback not abused (≤3 of 15 land on scope-admission replies)",
      sum(1 for x in replies if "outside my lane" in x or "beyond my knowledge" in x
          or "isn't something I track" in x or "career-only" in x) <= 3)
rr_this = s.post(BASE + "/api/chat", json={"message": "this resume looks good to you?"}).json()["reply"]
check("'this...' does NOT trigger greeting (word-boundary fix)",
      not rr_this.startswith("Hey!") and "What's on your mind" not in rr_this)


print("\n=== 8. DASHBOARD DATA ===")
r = s.get(BASE + "/api/history")
h = r.json()
check("history shape valid", len(h.get("labels", [])) > 0 and
      len(h["labels"]) == len(h["quality"]) == len(h["kinds"]))

print("\n=== 9. ADMIN ===")
sa = requests.Session()
sa.post(BASE + "/login", data={"email": "admin@truthlens.ai", "password": "Admin@12345"})
r = sa.get(BASE + "/admin/")
check("admin panel loads", r.status_code == 200 and b"Command" in r.content)
r = sa.post(BASE + "/admin/jobs/add",
            data={"title": "TESTJOB QA Engineer", "company": "TestCo",
                  "field": "Software Engineering", "skills": "python, pytest",
                  "location": "Remote"}, allow_redirects=False)
check("admin adds job", r.status_code in (301, 302))
r = sa.get(BASE + "/admin/")
check("job appears in panel", b"TESTJOB QA Engineer" in r.content)
sys.path.insert(0, str(ROOT))
import os
os.chdir(ROOT)
from app import create_app
from app.models import JobPosting
app = create_app()
with app.app_context():
    job = JobPosting.query.filter_by(title="TESTJOB QA Engineer").first()
    jid = job.id
r = sa.post(BASE + f"/admin/jobs/{jid}/toggle", allow_redirects=False)
check("admin toggles job", r.status_code in (301, 302))
with app.app_context():
    from app.extensions import db
    job2 = db.session.get(JobPosting, jid)
    check("toggle persisted (now hidden)", job2.active is False)
r = sa.post(BASE + f"/admin/jobs/{jid}/delete", allow_redirects=False)
with app.app_context():
    check("admin deletes job", JobPosting.query.filter_by(title="TESTJOB QA Engineer").first() is None)
r = s.get(BASE + "/admin/", allow_redirects=False)
check("non-admin forbidden from /admin", r.status_code == 403)

print("\n=== 10. SECURITY / EDGE ===")
r = requests.get(BASE + "/api/download/../../etc/passwd.docx")
check("path traversal blocked", r.status_code in (400, 404))
r = requests.get(BASE + "/nope")
check("404 page renders", r.status_code == 404 and b"404" in r.content)
r = s.post(BASE + "/api/upload", files={"file": ("note.exe.txt", io.BytesIO(resume_text.encode()), "text/plain")})
check("double-extension .exe.txt handled safely", r.status_code == 200, r.text[:150])

# the user's exact bug: raw PDF bytes uploaded as .txt must be rejected cleanly
pdf_bytes = (ROOT / "samples/sample_resume.pdf").read_bytes()
r = s.post(BASE + "/api/upload", files={"file": ("resume.txt", io.BytesIO(pdf_bytes), "text/plain")})
check("raw PDF bytes as .txt → friendly rejection", r.status_code == 400 and
      (b"binary" in r.content or b"readable text" in r.content or b"real extension" in r.content),
      r.text[:200])

print("\n" + "=" * 44)
if fails:
    print(f"❌ {len(fails)} FAILURES:")
    for f in fails:
        print("  •", f)
    sys.exit(1)
print("🎉 ALL TESTS PASSED")
