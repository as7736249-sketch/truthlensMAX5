/* ============================================================
   TruthLens AI — Demo App (100% client-side)
   Hash router · Resume Studio · Video Lab · Dashboard · Lens bot
   Everything runs locally: zero network, zero server.
   ============================================================ */
"use strict";

/* ------------------------------------------------ local state */
const store = {
  get history() { try { return JSON.parse(localStorage.getItem("tl_hist") || "[]"); } catch { return []; } },
  set history(v) { localStorage.setItem("tl_hist", JSON.stringify(v.slice(-60))); },
  push(kind, score, name) {
    const h = store.history;
    h.push({ kind, score, name, at: new Date().toISOString() });
    store.history = h;
  },
};
let currentResumeText = "";
let lastCareerField = null;

/* ------------------------------------------------ hash router */
const ROUTES = ["home", "studio", "interview", "video", "dashboard"];
function route() {
  let hash = (location.hash || "#home").slice(1);
  if (!ROUTES.includes(hash)) hash = "home";
  document.querySelectorAll(".route").forEach(s => s.classList.toggle("hidden", s.dataset.route !== hash));
  document.querySelectorAll("[data-nav]").forEach(a =>
    a.classList.toggle("active", a.dataset.nav === hash));
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (hash === "dashboard") renderDashboard();
}
window.addEventListener("hashchange", route);

/* ==============================================================
   RESUME STUDIO
   ============================================================== */
const SAMPLE_RESUME = `Aarav Sharma
Email: aarav.sharma.demo@gmail.com  Phone: +91 98765 43210
linkedin.com/in/aaravsharma

SUMMARY
In today's fast-paced world, I am a results-driven and passionate about leveraging cutting-edge technology to drive success. It is important to note that I am a team player and hard worker eager to contribute to a dynamic and results-oriented organization. Furthermore, I leverage best practices to foster growth and hit the ground running in a fast-paced environment.

EXPERIENCE
Software Intern — PixelForge Labs, Mohali
Jun 2024 - Aug 2024
Responsible for building REST apis with flask and mysql
Worked on improving dashboard performance which improved load time by 35%
helped with testing using pytest and git workflows
Duties included fixing bugs and writing documentation for the internal tools

PROJECTS
Deepfake Detection System — python, opencv, pytorch
Developed a video forensics tool that analyzes frames and flags likely AI-generated segments with 82% accuracy on a test set
Built a web interface with react and flask serving 1200+ requests per day
Recieved best project award in the annual tech fest

EDUCATION
B.Tech, Computer Science — Punjab Technical University
2021 - 2025 | CGPA 8.4

SKILLS
python, java, javascript, react, flask, sql, mysql, git, docker, machine learning, pandas, numpy, opencv, data structures, algorithms, html, css`;

function setResumeText(text, sourceName) {
  const warn = document.getElementById("binaryWarn");
  /* ---- guard: pasted raw file bytes instead of text ---- */
  const binaryKind = text ? TLX.isBinaryText(text) : null;
  if (binaryKind) {
    const hadGood = !!(currentResumeText && currentResumeText.trim());
    warn.classList.remove("hidden");
    const isPdfParts = binaryKind === "pdf-internals";
    document.getElementById("fileChip").innerHTML =
      `<div class="file-chip" style="background:rgba(255,107,129,.08);border-color:rgba(255,107,129,.4)">
       <div class="doc">⛔</div>
       <div><b>${isPdfParts ? "You pasted the raw internals of a PDF file — not your resume."
                             : "That isn't readable text — it's raw file code."}</b>
       <span>${isPdfParts
          ? "That <code>&lt;&lt;/Type/Catalog…&gt;&gt;</code> code is how a PDF stores pages, not the text you see on screen. Click <b>“📄 Open file…”</b> above and choose the actual <b>.pdf</b> — I extract the real text automatically."
          : "Use the file picker above and choose the actual .pdf / .docx file — I'll extract the text for you."}
         ${hadGood ? `<br><b>↩ Don't worry — your earlier resume is still loaded; the engines below still run on it.</b>` : ""}</span></div></div>`;
    if (hadGood) {
      // keep the good resume — do NOT nuke the studio (the "everything is dead" trap)
      document.getElementById("resumeText").value = currentResumeText;
      ["btnCheck", "btnAI", "btnFix", "btnCareer", "btnJD", "btnHeat", "btnCL", "btnATS"]
        .forEach(id => document.getElementById(id).disabled = false);
      TL.toast("Ignored the raw file code — your earlier resume is still active ✔", "error", 5200);
    } else {
      ["btnCheck", "btnAI", "btnFix", "btnCareer", "btnJD", "btnHeat", "btnCL", "btnATS"]
        .forEach(id => document.getElementById(id).disabled = true);
    }
    return;
  }
  warn.classList.add("hidden");
  currentResumeText = text;
  const enabled = !!text.trim();
  ["btnCheck", "btnAI", "btnFix", "btnCareer", "btnJD", "btnHeat", "btnCL", "btnATS"].forEach(id =>
    document.getElementById(id).disabled = !enabled);
  if (enabled) {
    const wc = text.split(/\s+/).filter(Boolean).length;
    document.getElementById("fileChip").innerHTML =
      `<div class="file-chip"><div class="doc">✅</div>
       <div><b>${escapeHtml(sourceName)}</b><span>${wc} words ready · 8 engines unlocked</span></div>
       <button class="x" id="chipX" title="clear">✕</button></div>`;
    document.getElementById("chipX").onclick = clearResume;
    TL.toast("Resume loaded — pick an engine below ✨", "success");
  } else clearResume(false);
}
function clearResume(toast = true) {
  currentResumeText = "";
  document.getElementById("resumeText").value = "";
  document.getElementById("fileChip").innerHTML = "";
  ["btnCheck", "btnAI", "btnFix", "btnCareer", "btnJD", "btnHeat", "btnCL", "btnATS"].forEach(id => document.getElementById(id).disabled = true);
  document.querySelectorAll("#pg-studio .result-panel").forEach(p => p.classList.remove("show"));
  if (toast) TL.toast("Cleared.", "info", 1800);
}
function showPanel(id) {
  document.querySelectorAll("#pg-studio .result-panel").forEach(p => p.classList.remove("show"));
  const el = document.getElementById(id);
  el.classList.add("show");
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}
const SEVS = { high: "🔴", medium: "🟡", low: "⚪" };
const catBar = (label, score, max, detail) =>
  `<div class="cat-bar"><div class="row"><span>${label}</span><span>${score}${max ? "/" + max : ""}</span></div>
   <div class="bar ${max && score / max < .5 ? "danger" : ""} ${(!max && score > 55) ? "danger" : ""}"><i data-w="${max ? 100 * score / max : score}"></i></div>
   ${detail ? `<p class="text-muted" style="font-size:12px;margin-top:3px">${detail}</p>` : ""}</div>`;

function runCheck() {
  const d = ENG.checker.check(currentResumeText, {});
  if (!d.ok) return TL.toast(d.error, "error");
  store.push("quality", d.score, "Quality check");
  document.getElementById("qualityScore").textContent = d.score;
  document.getElementById("gradeChip").textContent = "Grade " + d.grade;
  TL.gauge(document.getElementById("qualityGauge"), d.score,
    { color: d.score >= 85 ? "#7bf1a8" : d.score >= 65 ? "#22e0ff" : d.score >= 45 ? "#ffc86b" : "#ff6b81" });
  document.getElementById("catBars").innerHTML =
    Object.entries(d.categories).map(([k, v]) => catBar(k, v.score, v.max)).join("");
  TL.animateBars(document.getElementById("catBars"));
  document.getElementById("checkStats").innerHTML =
    `<div class="card" style="padding:16px"><b>${d.stats.words}</b> words · <b>${d.stats.bullets}</b> bullets · ~<b>${d.stats.pages_est}</b> page(s)</div>
     <div class="card" style="padding:16px"><b>${d.stats.quantified_pct}%</b> of bullets quantified · sections: ${d.sections_found.join(", ") || "none"}</div>`;
  document.getElementById("issueCount").textContent = `(${d.issues.length})`;
  document.getElementById("issueList").innerHTML = d.issues.length ? d.issues.map(i =>
    `<div class="issue"><div class="sev ${i.severity}">${SEVS[i.severity]}</div>
     <div><b>${escapeHtml(i.message)}</b><p>${escapeHtml(i.suggestion)}</p>${i.excerpt ? `<span class="ex">${escapeHtml(i.excerpt)}</span>` : ""}</div></div>`).join("")
    : '<div class="card" style="padding:16px">✨ No issues — exceptional resume.</div>';
  showPanel("resCheck");
}

function runAI() {
  const d = ENG.resumeAI.analyze(currentResumeText);
  if (!d.ok) return TL.toast(d.error, "error");
  store.push("ai_text", d.ai_probability, "AI text scan");
  document.getElementById("aiScore").textContent = d.ai_probability + "%";
  TL.gauge(document.getElementById("aiGauge"), d.ai_probability, {});
  const bandEl = document.getElementById("aiBand");
  bandEl.textContent = d.band;
  bandEl.className = d.tone === "danger" ? "pill-danger" : d.tone === "warn" ? "pill-warn" : d.tone === "good" ? "pill-good" : "";
  document.getElementById("aiConf").textContent =
    `Confidence: ${d.confidence} · ${d.stats.words} words · ${d.stats.sentences} sentences · avg ${d.stats.avg_sentence_len} w/sentence`;
  document.getElementById("aiSignals").innerHTML = d.signals.map(s =>
    catBar(s.name, s.score, 0, `${s.detail} <span class="mono" style="font-size:11px">${s.value}</span>`)).join("");
  TL.animateBars(document.getElementById("aiSignals"));
  document.getElementById("aiSentences").innerHTML = d.flagged_sentences.length ? d.flagged_sentences.map(f =>
    `<div class="hl-sentence"><div class="meta"><b>${f.score}% AI-ish</b><span>${escapeHtml(f.reason)}</span></div>“${escapeHtml(f.sentence)}”</div>`).join("")
    : '<div class="card" style="padding:16px">No strongly AI-patterned sentences. 🎉</div>';
  document.getElementById("aiDisclaimer").textContent = "⚠️ " + d.disclaimer;
  showPanel("resAI");
}

function runFix() {
  const d = ENG.fixer.fix(currentResumeText);
  document.getElementById("fixCount").textContent = d.change_count + " fixes";
  document.getElementById("fixAdded").textContent = d.sections_added.length
    ? "⚠️ Missing sections scaffolded with templates: " + d.sections_added.join(", ") : "";

  /* ---- summary chips by change type ---- */
  const counts = {};
  d.changes.forEach(c => counts[c.type] = (counts[c.type] || 0) + 1);
  const LABELS = { rewrite: "✍️ bullet rewrites", mechanics: "🔧 mechanics fixes", punctuation: "· punctuation", section: "➕ sections scaffolded" };
  document.getElementById("fixSummary").innerHTML =
    Object.entries(counts).map(([k, v]) => `<span class="chip">${LABELS[k] || k}: <b>${v}</b></span>`).join("");

  /* ---- before → after score delta (real re-score) ---- */
  const before = ENG.checker.check(currentResumeText, {});
  const after = ENG.checker.check(d.corrected_text, {});
  const delta = (after.ok && before.ok) ? after.score - before.score : null;
  document.getElementById("fixDelta").innerHTML = (after.ok && before.ok)
    ? `<div class="card" style="padding:18px 22px;margin-bottom:16px;display:flex;gap:22px;align-items:center;background:linear-gradient(120deg,rgba(123,241,168,.08),rgba(34,224,255,.06));border-color:rgba(123,241,168,.3)">
       <div style="font-size:15px">📊 Resume Score after fixing</div>
       <div style="font-size:26px;font-weight:800"><span class="text-muted" style="font-weight:500;text-decoration:line-through">${before.score}</span>
       &nbsp;→&nbsp;<span class="text-grad">${after.score}/100</span>
       ${delta > 0 ? `&nbsp;<span class="badge quality" style="font-size:13px">+${delta} improvement</span>` : delta === 0 ? "" : "&nbsp;—"}</div>
       <div class="text-muted" style="font-size:12.5px;margin-left:auto">Grade ${before.grade} → Grade ${after.grade}</div></div>`
    : (after.ok ? `<div class="card" style="padding:14px 22px;margin-bottom:16px;font-size:14.5px;background:rgba(123,241,168,.06);border-color:rgba(123,241,168,.25)">📊 Score after fixing: <b class="text-grad">${after.score}/100 (Grade ${after.grade})</b> <span class="text-muted">— original text was too short to score, so no before-comparison</span></div>` : "");

  /* ---- grouped before/after diff list ---- */
  const ICONS = { rewrite: "✍️ rewrite", mechanics: "🔧 mechanics", punctuation: "· punctuation", section: "➕ section" };
  document.getElementById("fixList").innerHTML = d.changes.length ? d.changes.map(c =>
    `<div class="diff"><span class="kind">${ICONS[c.type] || c.type}</span>
     <span class="before">${escapeHtml(c.before)}</span><span class="after">${escapeHtml(c.after)}</span></div>`).join("")
    : '<div class="card" style="padding:16px">Already clean — nothing to change. ✨</div>';

  /* ---- regenerated resume in an EDITABLE box (user tweaks, re-checks, copies) ---- */
  document.getElementById("fixEdit").value = d.corrected_text;
  document.getElementById("fixNote").textContent = "ℹ️ " + d.note
    + " The regenerated text repairs structure and language — it never invents achievements; add your real numbers before sending it out.";

  const currentFixed = () => document.getElementById("fixEdit").value;
  document.getElementById("dlTxt").onclick = () => {
    const blob = new Blob([currentFixed()], { type: "text/plain;charset=utf-8" });
    const a = document.getElementById("dlTxt");
    if (a.dataset.objurl) URL.revokeObjectURL(a.dataset.objurl);
    const u = URL.createObjectURL(blob);
    a.dataset.objurl = u;
    a.href = u;
    a.download = "TruthLens-Fixed-Resume.txt";
  };
  document.getElementById("btnCopyFixed").onclick = async () => {
    try { await navigator.clipboard.writeText(currentFixed()); TL.toast("Regenerated resume copied 📋", "success"); }
    catch { TL.toast("Clipboard blocked — use the .txt download instead.", "error"); }
  };
  window._fixedText = d.corrected_text;
  showPanel("resFix");
}

/* render the corrected resume in a readable, lightly-formatted view */
function formatPreview(text) {
  const SECTION_RE = /^(SUMMARY|OBJECTIVE|PROFILE|EXPERIENCE|WORK EXPERIENCE|EDUCATION|SKILLS|TECHNICAL SKILLS|PROJECTS|CERTIFICATIONS|CERTIFICATES|LANGUAGES|ACHIEVEMENTS|AWARDS|INTERESTS|DECLARATION|REFERENCES)\s*:?$/i;
  return escapeHtml(text).split("\n").map(line => {
    const s = line.trim();
    if (!s) return "<div style='height:8px'></div>";
    if (SECTION_RE.test(s))
      return `<div style="font-weight:800;letter-spacing:.14em;color:var(--cyan);font-size:12.5px;margin:14px 0 4px;border-bottom:1px solid rgba(34,224,255,.25);padding-bottom:3px">${s.toUpperCase()}</div>`;
    if (s.startsWith("•") || s.startsWith("-") || s.startsWith("*") || s.startsWith("["))
      return `<div style="padding-left:16px;margin:2px 0;font-size:13px;color:#cdd7ef">${line}</div>`;
    if (s.length < 14 && /[A-Z]/.test(s))
      return `<div style="font-size:16px;font-weight:800;margin-top:4px">${s}</div>`;
    return `<div style="font-size:13px;color:#cdd7ef;margin:2px 0">${line}</div>`;
  }).join("");
}

function runCareers() {
  const d = ENG.careers.matchFields(currentResumeText);
  const jobs = ENG.careers.recommendJobs(currentResumeText, d.top_fields);
  lastCareerField = d.top_fields[0] ? d.top_fields[0].field : null;
  document.getElementById("fieldCards").innerHTML = d.top_fields.length ? d.top_fields.map((f, i) =>
    `<div class="card career-card ${i === 0 ? "card-glow" : ""}">
     <div class="top"><h4>${["🥇", "🥈", "🥉"][i]} ${f.field}</h4><span class="fit">${f.fit}%</span></div>
     <p class="blurb">${f.blurb}</p>
     <div class="chips">${f.matched_skills.slice(0, 7).map(s => `<span class="chip">${s}</span>`).join("")}
     ${f.missing_skills.slice(0, 4).map(s => `<span class="chip miss">learn: ${s}</span>`).join("")}</div></div>`).join("")
    : '<div class="card" style="padding:16px">Not enough recognizable skills — add a Skills section with concrete technologies.</div>';
  if (d.radar.labels.length) TL.radarChart(document.getElementById("radar"), d.radar.labels, d.radar.values);
  document.getElementById("skillCount").textContent = `${d.skill_count} skills detected in your resume`;
  document.getElementById("skillChips").innerHTML = d.all_skills.map(s => `<span class="chip">${s}</span>`).join("");
  document.getElementById("jobCount").textContent = `(${jobs.length})`;
  document.getElementById("jobList").innerHTML = jobs.length ? jobs.map(j =>
    `<div class="card job-card"><div>
       <h4>${j.title}</h4>
       <div class="co">${j.company} · ${j.location}${j.salary ? ' · <span class="sal">' + j.salary + "</span>" : ""}</div>
       ${j.match_skills.length ? `<div class="chips mt-2">${j.match_skills.map(s => `<span class="chip">${s}</span>`).join("")}</div>` : ""}
     </div><button type="button" class="btn btn-ghost btn-sm apply" onclick="TL.toast('Live apply links + Adzuna jobs run on the Flask server 🚀','info')">Apply ↗</button></div>`).join("")
    : '<div class="card" style="padding:16px">No matching postings right now — check back soon.</div>';
  showPanel("resCareer");
}

/* ==============================================================
   VIDEO LAB (real in-browser analysis)
   ============================================================== */
function showVidErr(title, detail) {
  document.getElementById("vidErr").innerHTML =
    `<div class="card" style="padding:16px 18px;margin-bottom:14px;background:rgba(255,107,129,.08);border-color:rgba(255,107,129,.4)">
      <b style="font-size:15px">⚠️ ${title}</b>
      <p style="font-size:13.5px;margin-top:6px">${detail}</p>
      <p class="text-muted" style="font-size:12.5px;margin-top:8px">💡 Quick fixes: use <b>MP4 (H.264)</b> — iPhone/Android <b>.mov (HEVC)</b> and many .mkv files
      can't be decoded in a browser, so convert them first (any free converter works) · keep it under ~250 MB ·
      photos work too — JPG/PNG/WEBP are scanned with the single-image engine.</p>
    </div>`;
}
function clearVidErr() { document.getElementById("vidErr").innerHTML = ""; }

async function runVideo(file) {
  const prog = document.getElementById("vprog");
  const bar = document.getElementById("vprogBar"), pct = document.getElementById("vprogPct"), txt = document.getElementById("vprogText");
  document.getElementById("vres").classList.remove("show");
  clearVidErr();
  /* -------- pre-flight checks with plain-English reasons -------- */
  if (!file || !file.size) { showVidErr("Empty file", "That file is 0 bytes — nothing to analyze. Re-export or download the video again."); return; }
  if (file.size > 250 * 1024 * 1024) { showVidErr(`Too large (${(file.size / 1048576).toFixed(0)} MB)`, "In-browser analysis is happiest under ~250 MB — trim or compress the clip first."); return; }
  const name = (file.name || "").toLowerCase();
  const looksVideo = /\.(mp4|webm|mov|m4v|avi|mkv)$/.test(name) || (file.type || "").startsWith("video/");
  const looksImage = /\.(jpe?g|png|webp|bmp)$/.test(name) || (file.type || "").startsWith("image/");
  if (looksImage && !looksVideo) return runImage(file);
  if (!looksVideo) { showVidErr("That doesn't look like a video or photo", `Got “${file.name}” (${file.type || "unknown type"}). Pick a video (.mp4 / .webm / .mov) or a photo (.jpg / .png / .webp).`); return; }

  prog.classList.add("show");
  try {
    const r = await ENG.video.analyze(file, (p, label) => {
      bar.style.width = Math.round(p * 100) + "%";
      pct.textContent = Math.round(p * 100) + "%";
      txt.textContent = label;
    });
    prog.classList.remove("show");
    clearVidErr();
    renderVideo(r);
  } catch (e) {
    prog.classList.remove("show");
    const msg = String(e && e.message || "");
    showVidErr("Couldn't read that video", /decode|format|too long to load/i.test(msg)
      ? "Your browser can't decode this file (usually <b>HEVC/H.265</b> from a phone, or an unusual codec inside .mov/.mkv). Convert it to <b>MP4 H.264</b> and try again — the scan takes ~5 seconds after that."
      : (msg || "Something went wrong while reading the frames."));
  }
}
async function runImage(file) {
  const prog = document.getElementById("vprog");
  const bar = document.getElementById("vprogBar"), pct = document.getElementById("vprogPct"), txt = document.getElementById("vprogText");
  document.getElementById("vres").classList.remove("show");
  clearVidErr();
  prog.classList.add("show");
  try {
    const r = await ENG.video.analyzeImage(file, (p, label) => {
      bar.style.width = Math.round(p * 100) + "%";
      pct.textContent = Math.round(p * 100) + "%";
      txt.textContent = label;
    });
    prog.classList.remove("show");
    clearVidErr();
    renderVideo(r);
  } catch (e) {
    prog.classList.remove("show");
    showVidErr("Couldn't read that image", String(e && e.message || "Something went wrong while reading the pixels."));
  }
}
function renderVideo(r) {
  document.getElementById("vidScore").textContent = r.ai_probability + "%";
  TL.gauge(document.getElementById("vidGauge"), r.ai_probability, {});
  const band = document.getElementById("vidBand");
  band.textContent = r.band;
  band.className = r.tone === "danger" ? "pill-danger" : r.tone === "warn" ? "pill-warn" : "pill-good";
  document.getElementById("vidStats").textContent = r.media === "image"
    ? `Confidence: ${r.confidence} · photo ${r.stats.width}×${r.stats.height}px · single-image engine`
    : `Confidence: ${r.confidence} · ${r.stats.frames_sampled} frames sampled · ${r.stats.duration_s}s duration`;
  document.getElementById("vidSignals").innerHTML = r.signals.map(s =>
    catBar(s.name + (s.value === "skipped" ? " ⤳ server-only" : ""), s.score, 0, s.detail)).join("");
  TL.animateBars(document.getElementById("vidSignals"));
  const onePoint = r.media === "image" || (r.timeline || []).length < 2;
  const tlHead = document.getElementById("vidTlHead");
  if (tlHead) tlHead.style.display = onePoint ? "none" : "";
  document.getElementById("vidTimeline").style.display = onePoint ? "none" : "";
  if (!onePoint) TL.sparkline(document.getElementById("vidTimeline"), r.timeline.map(p => p.score),
    { color: r.ai_probability > 50 ? "#ff6ec7" : "#22e0ff" });
  document.getElementById("vidDisclaimer").textContent = "⚠️ " + r.disclaimer;
  store.push("video", r.ai_probability, "Video scan");
  const el = document.getElementById("vres");
  el.classList.add("show");
  el.scrollIntoView({ behavior: "smooth" });
}

/* ==============================================================
   SENTENCE HEATMAP + HUMANIZER (client-side) — ENG.heatmap
   ============================================================== */
function runHeat(rescan) {
  const text = rescan ? (document.getElementById("heatEdit").value || "").trim() : currentResumeText;
  const d = ENG.heatmap.analyze(text);
  if (!d.ok) { TL.toast(d.error || "Heatmap failed.", "error"); return; }
  const band = document.getElementById("heatBand");
  band.textContent = d.band;
  band.className = "badge " + (d.tone === "danger" ? "risk" : d.tone === "warn" ? "warn" : "good");
  document.getElementById("heatStats").innerHTML =
    `<span class="chip">Avg AI-look: <b id="heatAvg">${d.avg}</b></span>
     <span class="chip"><b>${d.stats.sentences}</b> sentences</span>
     <span class="chip"><b>${d.stats.flagged}</b> flagged</span>
     <span class="chip"><b>${d.stats.clean_pct}%</b> clean</span>
     <span class="chip">${d.applied_count} auto-fixes applied</span>`;
  const changeByBefore = {};
  d.changes.forEach(c => { if (c.applied && !changeByBefore[c.before]) changeByBefore[c.before] = c; });
  document.getElementById("heatList").innerHTML = d.sentences.map(e => {
    const col = e.tone === "high" ? "255,107,129" : e.tone === "mid" ? "255,209,102" : "123,241,168";
    const alpha = e.tone === "high" ? 0.28 : e.tone === "mid" ? 0.18 : 0.07;
    const sug = changeByBefore[e.text];
    return `<div style="padding:10px 14px;border-left:3px solid rgba(${col},.8);background:rgba(${col},${alpha});border-radius:10px">
      <div style="font-size:14px;line-height:1.55">${escapeHtml(e.text)} <span class="text-muted" style="font-size:12px">· ${e.score}</span></div>
      ${e.cues.length ? `<div class="chips mt-2">${e.cues.map(c => `<span class="chip" style="font-size:11.5px" title="${escapeHtml(c.fix)}">⚑ ${escapeHtml(c.cue)} → ${escapeHtml(c.fix)}</span>`).join("")}</div>` : ""}
      ${sug ? `<div style="font-size:13px;margin-top:6px;color:var(--green)">↳ Suggestion applied below: “${escapeHtml(sug.after.slice(0, 120))}${sug.after.length > 120 ? "…" : ""}”</div>` : ""}
    </div>`;
  }).join("");
  document.getElementById("heatEdit").value = d.humanized_text;
  document.getElementById("heatNote").textContent = "⚖️ " + d.honesty_note;
  document.getElementById("heatMsg").textContent = "";
  if (!rescan) { showPanel("resHeat"); store.push("heatmap", d.avg, "Sentence heatmap"); }
}

/* ==============================================================
   COVER LETTER (client-side) — ENG.coverLetter
   ============================================================== */
function wireCL() {
  const $ = id => document.getElementById(id);
  $("btnCL").addEventListener("click", () => {
    if (!$("clJD").value.trim() && $("jdText").value.trim())
      $("clJD").value = $("jdText").value.trim();  // reuse the JD already analyzed
    showPanel("resCL");
    $("clInputWrap").classList.remove("hidden");
    $("clOut").classList.add("hidden");
    $("clErr").textContent = "";
  });
  $("btnCLUseJD").addEventListener("click", () => {
    const jd = $("jdText").value.trim();
    $("clErr").textContent = jd ? "JD pulled in ✔"
      : "No JD pasted in “Match a Job” yet — paste it there or here.";
    if (jd) $("clJD").value = jd;
  });
  $("clAgain").addEventListener("click", () => {
    $("clOut").classList.add("hidden"); $("clInputWrap").classList.remove("hidden");
  });
  $("btnCLRun").addEventListener("click", () => {
    $("clErr").textContent = "";
    const d = ENG.coverLetter.generate(currentResumeText, {
      jd: $("clJD").value.trim(), name: $("clName").value.trim(),
      company: $("clCompany").value.trim(), role: $("clRole").value.trim(),
    });
    if (!d.ok) { $("clErr").textContent = d.error; return; }
    renderCL(d);
    store.push("cover_letter", d.stats.placeholders ? d.stats.placeholders : 100,
      "✉️ Cover letter" + (d.meta.company && d.meta.company !== "[Company]" ? " → " + d.meta.company : ""));
  });
  $("clCopy").addEventListener("click", async () => {
    const t = $("clEdit").value;
    try { await navigator.clipboard.writeText(t); $("clMsg").textContent = "Copied ✅"; }
    catch { $("clEdit").select(); document.execCommand("copy"); $("clMsg").textContent = "Copied ✅"; }
  });
  $("clDl").addEventListener("click", () => {
    const blob = new Blob([$("clEdit").value], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "TruthLens-Cover-Letter.txt";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(a.href);
    $("clMsg").textContent = "Downloaded ⬇";
  });

  function renderCL(d) {
    $("clInputWrap").classList.add("hidden");
    $("clOut").classList.remove("hidden");
    const chip = $("clMetaChip");
    chip.textContent = d.meta.jd_used ? "tailored to your JD" : "general — paste a JD to tailor";
    chip.className = "badge " + (d.meta.jd_used ? "quality" : "warn");
    $("clStats").innerHTML =
      `<span class="chip">${d.stats.words} words</span>
       <span class="chip"><b>${d.stats.facts_used}</b> real facts pulled from your resume</span>
       <span class="chip"><b>${d.stats.skills_referenced}</b> skills referenced</span>
       <span class="chip">${d.stats.placeholders} bracket${d.stats.placeholders === 1 ? "" : "s"} to fill</span>`;
    $("clEdit").value = d.letter;
    $("clChecklist").innerHTML = d.checklist.length
      ? d.checklist.map(c => `<div class="diff" style="font-size:13.5px"><span class="kind">${escapeHtml(c.placeholder)}</span><span>${escapeHtml(c.why)}</span></div>`).join("")
      : '<div class="card" style="padding:14px">No brackets left — every line is grounded in your resume. ✨</div>';
    $("clNote").textContent = "⚖️ " + d.honesty_note;
    $("clMsg").textContent = "";
    $("resCL").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

/* ==============================================================
   ATS TEMPLATES (client-side) — ENG.ats
   ============================================================== */
function wireATS() {
  const $ = id => document.getElementById(id);
  const TPL = [
    { id: "classic", name: "Classic ATS", hint: "Summary → Experience → Education → Skills" },
    { id: "technical", name: "Technical / Engineering", hint: "Summary → Skills first → Experience" },
    { id: "fresher", name: "Fresher / Graduate", hint: "Summary → Education first → Skills → Projects" },
    { id: "compact", name: "Compact One-Pager", hint: "Summary → Experience → Skills inline" },
  ];
  let atsTid = "classic";
  const BLURBS = () => ENG.ats.TEMPLATES;

  function renderCards() {
    const T = BLURBS();
    $("atsCards").innerHTML = TPL.map(t =>
      `<div class="card ats-card" data-tid="${t.id}" style="padding:14px;cursor:pointer;border:${t.id === atsTid ? "2px solid var(--green,#7bf1a8)" : "1px solid var(--border,rgba(255,255,255,.09))"}">
        <b style="font-size:14.5px">${t.name}</b>
        <div class="text-muted" style="font-size:12px;margin:4px 0 6px">${t.hint}</div>
        <div style="font-size:12.5px;line-height:1.45">${escapeHtml(T[t.id].blurb)}</div>
      </div>`).join("");
    document.querySelectorAll(".ats-card").forEach(c => c.addEventListener("click", () => {
      atsTid = c.dataset.tid; renderCards();
    }));
  }

  $("btnATS").addEventListener("click", () => {
    showPanel("resATS");
    renderCards();
    $("atsPick").classList.remove("hidden");
    $("atsOut").classList.add("hidden");
    $("atsErr").textContent = "";
  });
  $("atsAgain").addEventListener("click", () => {
    $("atsOut").classList.add("hidden"); $("atsPick").classList.remove("hidden");
  });
  $("btnATSRun").addEventListener("click", () => {
    $("atsErr").textContent = "";
    const d = ENG.ats.build(currentResumeText, atsTid);
    if (!d.ok) { $("atsErr").textContent = d.error; return; }
    renderATS(d);
    store.push("ats_template", d.verification.count, "📄 ATS " + d.template.name);
  });
  $("atsCopy").addEventListener("click", async () => {
    const t = $("atsEdit").value;
    try { await navigator.clipboard.writeText(t); $("atsMsg").textContent = "Copied ✅"; }
    catch { $("atsEdit").select(); document.execCommand("copy"); $("atsMsg").textContent = "Copied ✅"; }
  });
  $("atsDl").addEventListener("click", () => {
    const blob = new Blob([$("atsEdit").value], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "TruthLens-ATS-" + atsTid + ".txt";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(a.href);
    $("atsMsg").textContent = "Downloaded ⬇";
  });

  function renderATS(d) {
    $("atsPick").classList.add("hidden");
    $("atsOut").classList.remove("hidden");
    $("atsMetaChip").textContent = d.template.name;
    $("atsStats").innerHTML =
      `<span class="chip">${d.words} words</span>
       <span class="chip">${d.contact_found.email ? "✅" : "⚠️ no"} email</span>
       <span class="chip">${d.contact_found.phone ? "✅" : "⚠️ no"} phone</span>
       <span class="chip">${d.contact_found.links} link(s)</span>
       <span class="chip"><b>${d.sections_found.length}</b> sections detected</span>` +
      (d.sections_added.length ? ` <span class="chip" style="border-color:#ffd16666">⚠️ scaffolded: ${d.sections_added.join(", ")} — fill truthfully</span>` : "");
    const v = d.verification, ver = $("atsVerif");
    ver.style.background = v.core_ok ? "rgba(123,241,168,.07)" : "rgba(255,209,102,.08)";
    ver.style.borderColor = v.core_ok ? "rgba(123,241,168,.3)" : "rgba(255,209,102,.35)";
    ver.innerHTML = escapeHtml(v.message) +
      ` <span class="chips" style="display:inline-flex;gap:6px;margin-left:8px">${v.reparsed_sections.map(s => `<span class="chip" style="font-size:11px">${s}</span>`).join("")}</span>`;
    $("atsEdit").value = d.rendered;
    $("atsNote").textContent = "⚖️ " + d.note + (d.fallback ? " " + d.fallback : "");
    $("atsMsg").textContent = "";
    $("resATS").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

document.addEventListener("DOMContentLoaded", wireATS);

/* ==============================================================
   JD MATCH (offline) — ENG.jdMatch
   ============================================================== */
const SAMPLE_JD = `Software Engineer — Backend (Python)

We are looking for a Software Engineer with 2+ years of experience to build scalable backend services. You will design REST APIs, work with Flask and MySQL, and ship features with Docker and Git in an agile team.

Required skills: Python, Flask, REST API design, SQL or MySQL, Git, Docker, data structures and algorithms. Familiarity with JavaScript and React is a plus. Experience with machine learning is a bonus, not required.

You will collaborate with product managers, write tested and reviewable code, optimize database queries, and help mentor junior engineers over time.`;

function wireJD() {
  const $ = id => document.getElementById(id);
  $("btnJD").addEventListener("click", () => {
    const p = $("resJD");
    p.classList.remove("hidden");
    $("jdInputWrap").classList.remove("hidden");
    $("jdOut").classList.add("hidden");
    p.scrollIntoView({ behavior: "smooth", block: "start" });
    $("jdText").focus();
  });
  $("btnJDSample").addEventListener("click", () => {
    $("jdText").value = SAMPLE_JD;
    TL.toast("Sample job post loaded — hit Analyze ✨", "info", 2200);
  });
  $("jdAgain").addEventListener("click", () => {
    $("jdOut").classList.add("hidden"); $("jdInputWrap").classList.remove("hidden");
  });
  $("jdCopy").addEventListener("click", async e => {
    try { await navigator.clipboard.writeText($("jdSummary").value);
          e.target.textContent = "Copied ✔"; setTimeout(() => e.target.textContent = "Copy", 1800); }
    catch { TL.toast("Select & copy manually", "info"); }
  });
  $("btnJDRun").addEventListener("click", () => {
    const jd = $("jdText").value.trim();
    const d = ENG.jdMatch.match(currentResumeText, jd);
    if (!d.ok) { TL.toast(d.error, "error", 5000); return; }
    renderJD(d);
    store.push("jd_match", d.score, "🎯 " + (jd.split(/\r?\n/)[0].slice(0, 42) || "Job post"));
  });

  function renderJD(d) {
    $("jdInputWrap").classList.add("hidden");
    $("jdOut").classList.remove("hidden");
    const col = d.score >= 78 ? "#7bf1a8" : d.score >= 58 ? "#22e0ff" : d.score >= 38 ? "#ffc86b" : "#ff6b81";
    TL.gauge($("jdGauge"), d.score, { color: col });
    $("jdScore").textContent = d.score;
    const chip = $("jdBandChip");
    chip.textContent = d.band; chip.className = "badge " + d.color;
    const LBL = { skill_coverage: "Skill coverage", keyword_coverage: "Keyword coverage",
                  field_alignment: "Field alignment", seniority: "Seniority" };
    $("jdBars").innerHTML = Object.keys(d.weights).map(k => {
      const pct = Math.round((d.parts[k] ?? 0) * 100);
      return `<div class="cat-bar"><div class="row"><span>${LBL[k]}</span><span>${pct}%</span></div>
        <div class="bar ${pct < 50 ? "danger" : ""}"><i data-w="${pct}"></i></div></div>`;
    }).join("");
    if (TL.animateBars) TL.animateBars($("jdBars"));
    $("jdSeniority").textContent = "🎓 " + d.seniority_note;
    $("jdMatchedN").textContent = `(${d.matched_skills.length})`;
    $("jdMatched").innerHTML = d.matched_skills.map(s => `<span class="chip">${s}</span>`).join("")
      || '<span class="text-muted" style="font-size:13px">none detected</span>';
    $("jdMissingN").textContent = `(${d.missing_skills.length})`;
    $("jdMissing").innerHTML = d.missing_skills.map(s => `<span class="chip miss">${s}</span>`).join("")
      || '<span class="text-muted" style="font-size:13px">nothing missing 🎉</span>';
    $("jdKwWrap").style.display = d.keywords_missing.length ? "" : "none";
    $("jdKeywords").innerHTML = d.keywords_missing.map(k => `<span class="chip miss">${k}</span>`).join("");
    $("jdSummary").value = d.tailor.summary_suggestion;
    $("jdWeave").innerHTML = d.tailor.weave.map(w =>
      `<div class="diff" style="font-size:13.5px"><span class="kind">${w.kind === "strengthen" ? "💪 strengthen" : "⚠️ add-if-true"}</span>
       <span>${w.tip}</span></div>`).join("");
    $("jdHonesty").textContent = d.tailor.honesty_note;
    $("resJD").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
document.addEventListener("DOMContentLoaded", wireJD);
document.addEventListener("DOMContentLoaded", wireCL);

/* ==============================================================
   INTERVIEW PREP (offline) — ENG.interview + voice
   ============================================================== */
const iv = (() => {
  let QS = [], ivSkills = [], cur = -1, perQ = {};
  try { perQ = JSON.parse(localStorage.getItem("tl_iv") || "{}"); } catch (e) { perQ = {}; }
  const $ = id => document.getElementById(id);
  const save = () => localStorage.setItem("tl_iv", JSON.stringify(perQ));
  const CAT_ICON = { Behavioral: "🧠", Situational: "🎭" };
  const catIcon = c => CAT_ICON[c] || (c.startsWith("Technical") ? "⚙️" : "📄");

  /* ---- voice capture with live timer (feature-guarded) ---- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, recording = false, recStart = 0, recSecs = 0, timer = null;

  function wire() {
    // role select
    const sel = $("ivRole");
    for (const f of ENG.interview.FIELDS) {
      const o = document.createElement("option");
      o.value = f; o.textContent = f; sel.appendChild(o);
    }
    $("ivGen").addEventListener("click", generate);
    $("ivPrev").addEventListener("click", () => openQ((cur - 1 + QS.length) % QS.length));
    $("ivNext").addEventListener("click", () => openQ((cur + 1) % QS.length));
    $("ivAnswer").addEventListener("input", updateWords);
    $("ivScore").addEventListener("click", scoreNow);
    $("ivSpeak").addEventListener("click", speak);
    $("ivMic").addEventListener("click", () => recording ? stopRec() : startRec());

    if (!SR) { $("ivMic").style.opacity = .45; $("ivMic").title = "Voice needs Chrome/Edge — typing works fine."; }
    else {
      rec = new SR(); rec.lang = "en-IN"; rec.interimResults = true; rec.continuous = true;
      rec.onresult = e => {
        let final = "", interim = "";
        for (const r of e.results) (r.isFinal ? final += r[0].transcript + " " : interim += r[0].transcript);
        if (final) $("ivAnswer").value = ($("ivAnswer").value + " " + final).replace(/\s+/g, " ").trim();
        $("ivRec").textContent = "🔴 " + recSecs + "s — " + (interim ? "“" + interim.slice(-60) + "”" : "listening…");
        updateWords();
      };
      rec.onerror = e => { stopRec(); if (e.error !== "no-speech") TL.toast("Mic: " + e.error, "error"); };
      rec.onend = () => { if (recording) { try { rec.start(); } catch (e) {} } };
    }
    refreshMeta();
  }

  function refreshMeta() {
    const n = (currentResumeText.match(/\S+/g) || []).length;
    $("ivMeta").innerHTML = currentResumeText.trim()
      ? `Using the resume loaded in the Studio (<b>${n} words</b>) ✔ — questions are personalized to its skills.`
      : `No resume loaded yet — go to <a href="#studio" style="color:var(--cyan)">Resume Studio</a> and load the sample or your own text first.`;
  }

  function startRec() {
    if (!SR || !rec) { TL.toast("Voice not supported in this browser — type your answer instead.", "info"); return; }
    recording = true; recStart = Date.now(); recSecs = 0;
    $("ivMic").textContent = "⏹ Stop & use this answer";
    $("ivRec").textContent = "🔴 0s — listening…";
    timer = setInterval(() => { recSecs = Math.round((Date.now() - recStart) / 1000);
      $("ivRec").textContent = "🔴 " + recSecs + "s — listening…"; }, 1000);
    try { rec.start(); } catch (e) {}
  }
  function stopRec() {
    recording = false; clearInterval(timer);
    if (rec) try { rec.stop(); } catch (e) {}
    recSecs = Math.max(recSecs, Math.round((Date.now() - recStart) / 1000));
    $("ivMic").textContent = "🎤 Answer by voice";
    $("ivRec").textContent = "Recorded " + recSecs + "s — speaking pace will be scored from this.";
  }
  function speak() {
    if (!("speechSynthesis" in window) || cur < 0) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(QS[cur].question);
    u.rate = 0.95; speechSynthesis.speak(u);
  }
  function updateWords() {
    const n = ($("ivAnswer").value.match(/\S+/g) || []).length;
    $("ivWords").textContent = n + " words" + (n >= 60 && n <= 140 ? " — ideal length ✔" : "");
  }

  function generate() {
    refreshMeta();
    const role = $("ivRole").value || null;
    const d = ENG.interview.generate(currentResumeText, role, 12);
    if (!d.ok) { TL.toast(d.error, "error", 5200); return; }
    QS = d.questions; ivSkills = d.skills; cur = -1;
    $("ivField").textContent = "🎯 " + d.field + " · " + d.count + " questions";
    renderBoard();
    $("ivBoardCard").classList.remove("hidden");
    $("ivPractice").classList.add("hidden");
    $("ivBoardCard").scrollIntoView({ behavior: "smooth", block: "start" });
    TL.toast(d.count + " personalized questions ready ✨", "success");
  }

  function renderBoard() {
    $("ivBoard").innerHTML = QS.map((q, i) => {
      const done = perQ[q.id];
      return `<div class="card ivrow" data-i="${i}" style="padding:12px 16px;cursor:pointer;display:flex;gap:12px;align-items:center">
        <span style="font-size:18px">${catIcon(q.category)}</span>
        <div style="flex:1"><div style="font-weight:600;font-size:14.5px">${TL.esc ? TL.esc(q.question) : q.question}</div>
        <div class="text-muted" style="font-size:12px">${q.category}</div></div>
        ${done != null ? `<span class="badge ${done >= 80 ? "quality" : done >= 60 ? "good" : done >= 40 ? "warn" : "risk"}">${done}</span>`
                       : '<span class="text-muted" style="font-size:12px">practice →</span>'}
      </div>`;
    }).join("");
    document.querySelectorAll(".ivrow").forEach(el =>
      el.addEventListener("click", () => openQ(+el.dataset.i)));
    const doneCount = QS.filter(q => perQ[q.id] != null).length;
    const scores = QS.filter(q => perQ[q.id] != null).map(q => perQ[q.id]);
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    $("ivProgress").textContent = doneCount
      ? `Practiced ${doneCount}/${QS.length} · avg ${avg}/100` : "Click any question to practice";
  }

  function openQ(i) {
    if (recording) stopRec();
    cur = i;
    const q = QS[i];
    $("ivCat").textContent = catIcon(q.category) + " " + q.category;
    $("ivQ").textContent = q.question;
    $("ivTip").textContent = q.tip;
    $("ivAnswer").value = ""; updateWords(); recSecs = 0;
    $("ivRec").textContent = "";
    $("ivModel").textContent = q.model;
    $("ivResult").classList.add("hidden");
    $("ivPractice").classList.remove("hidden");
    $("ivPractice").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function scoreNow() {
    if (cur < 0) return;
    if (recording) stopRec();
    const q = QS[cur];
    const d = ENG.interview.score(q.question, $("ivAnswer").value, ivSkills, q.category, recSecs > 3 ? recSecs : null);
    if (!d.ok) { TL.toast(d.error, "error", 4500); return; }
    renderScore(d);
    perQ[q.id] = Math.max(perQ[q.id] || 0, d.score); save();
    store.push("interview", d.score, "🎤 " + (q.question.length > 46 ? q.question.slice(0, 46) + "…" : q.question));
    renderBoard();
  }

  function renderScore(d) {
    $("ivResult").classList.remove("hidden");
    const col = d.score >= 80 ? "#7bf1a8" : d.score >= 60 ? "#22e0ff" : d.score >= 45 ? "#ffc86b" : "#ff6b81";
    TL.gauge($("ivGauge"), d.score, { color: col });
    $("ivScoreVal").textContent = d.score;
    const LABELS = { structure: "Structure", delivery: "Delivery", confidence: "Confidence",
                     completeness: d.star ? "STAR story" : "Specificity", relevance: "Relevance" };
    $("ivBars").innerHTML = Object.keys(LABELS).map(k => {
      const pct = Math.round(d.parts[k] * 100);
      return `<div class="cat-bar"><div class="row"><span>${LABELS[k]}</span><span>${pct}%</span></div>
        <div class="bar ${pct < 50 ? "danger" : ""}"><i data-w="${pct}"></i></div></div>`;
    }).join("");
    if (TL.animateBars) TL.animateBars($("ivBars"));
    const chips = [`<span class="badge ${d.color}">${d.band}</span>`, `<span class="chip">${d.words} words</span>`];
    if (d.pace) chips.push(`<span class="chip">🗣 ${d.pace.wpm} wpm ${d.pace.score === 1 ? "✔" : ""}</span>`);
    if (d.metrics_found.length) chips.push(`<span class="chip">🔢 ${d.metrics_found.slice(0, 3).join(" · ")}</span>`);
    $("ivChips").innerHTML = chips.join("");
    $("ivStar").innerHTML = d.star
      ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0">'
        + Object.entries(d.star).map(([k, v]) =>
          `<span class="chip" style="${v ? "" : "opacity:.45"}">${v ? "✅" : "⬜"} ${k}</span>`).join("") + "</div>"
      : "";
    $("ivFeedback").innerHTML = d.feedback.map(f => `<li style="font-size:14px">${f}</li>`).join("");
  }

  document.addEventListener("DOMContentLoaded", wire);
  return { refreshMeta };
})();

/* ---- keep interview setup in sync when studio text changes ---- */
const _setResumeTextIv = setResumeText;
setResumeText = function (text, sourceName) {
  _setResumeTextIv(text, sourceName);
  if (document.getElementById("ivMeta")) iv.refreshMeta();
};

/* ==============================================================
   DEMO DASHBOARD (localStorage-backed)
   ============================================================== */
function renderDashboard() {
  const h = store.history.filter(a => a.score != null);
  const quality = h.filter(a => a.kind === "quality");
  const ai = h.filter(a => a.kind === "ai_text");
  const set = (id, v) => document.getElementById(id).textContent = v;
  set("dTotal", h.length);
  set("dAvg", quality.length ? (quality.reduce((s, a) => s + a.score, 0) / quality.length).toFixed(1) : "—");
  set("dBest", quality.length ? Math.max(...quality.map(a => a.score)) : "—");
  set("dScans", ai.length + h.filter(a => a.kind === "video").length);
  const ivs = h.filter(a => a.kind === "interview");
  set("dIv", ivs.length);
  set("dIvAvg", ivs.length ? "avg answer " + Math.round(ivs.reduce((s, a) => s + a.score, 0) / ivs.length) + "/100" : "no practice yet");
  const tbody = document.getElementById("dRows");
  if (!h.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-muted" style="text-align:center;padding:28px">No analyses yet this session — run a Quality Check in the Studio.</td></tr>`;
    const c = document.getElementById("historyChart");
    c.replaceWith(c.cloneNode()); // clear
    return;
  }
  const labels = h.map(a => new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  TL.lineChart(document.getElementById("historyChart"), labels, [
    { data: h.map(a => a.kind === "quality" ? a.score : null), color: "#22e0ff", fill: true },
    { data: h.map(a => a.kind === "ai_text" ? a.score : (a.kind === "video" ? a.score : null)), color: "#9d7bff", fill: true },
  ]);
  tbody.innerHTML = h.slice(-8).reverse().map(a =>
    `<tr><td class="text-muted">${new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
     <td>${a.name}</td>
     <td><span class="badge ${a.kind}">${{ quality: "Quality", ai_text: "AI Text", video: "Video", interview: "🎤 Interview", jd_match: "🎯 JD Match" }[a.kind]}</span></td>
     <td><b>${a.score}${(a.kind === "ai_text" || a.kind === "video") ? "%" : "/100"}</b></td></tr>`).join("");
}

/* ==============================================================
   LENS BOT (local) — hooks into the chat widget in main.js
   ============================================================== */
window.TL_LOCAL_BOT = function (message) {
  const hist = store.history.filter(a => a.score != null && a.kind === "quality");
  return ENG.bot.reply(message, {
    last_score: hist.length ? hist[hist.length - 1].score : null,
    top_field: lastCareerField,
  });
};

/* ==============================================================
   WIRING
   ============================================================== */
document.addEventListener("DOMContentLoaded", () => {
  route();

  // textarea + buttons
  const ta = document.getElementById("resumeText");
  ta.addEventListener("input", () => setResumeText(ta.value, "pasted resume text"));
  document.getElementById("btnSample").addEventListener("click", () => {
    ta.value = SAMPLE_RESUME;
    setResumeText(SAMPLE_RESUME, "sample_resume.txt (built-in demo)");
  });
  document.getElementById("btnTxtFile").addEventListener("click", () =>
    document.getElementById("txtInput").click());
  document.getElementById("txtInput").addEventListener("change", async e => {
    const f = e.target.files[0];
    if (!f) return;
    const btn = document.getElementById("btnTxtFile");
    btn.textContent = "⏳ Extracting text…";
    btn.disabled = true;
    try {
      const { text, kind } = await TLX.extract(f);
      ta.value = text;
      const dg = (TLX.lastDiag && TLX.lastDiag.short) || "";
      setResumeText(text, `${f.name} (${kind.toUpperCase()} auto-extracted${dg ? " · " + dg : ""})`);
      if (kind !== "txt") TL.toast(`Extracted text from your ${kind.toUpperCase()} ✨`, "success");
    } catch (err) {
      TL.toast(err.message || "Couldn't read that file.", "error", 6000);
      ta.value = "";
      setResumeText("", "");
    }
    btn.innerHTML = "📄 Open file… <small>(.txt · .pdf · .docx)</small>";
    btn.disabled = false;
  });

  document.getElementById("btnCheck").addEventListener("click", runCheck);
  document.getElementById("btnHeat").addEventListener("click", () => runHeat(false));
  document.getElementById("heatRescan").addEventListener("click", () => {
    const msg = document.getElementById("heatMsg");
    const oldAvg = parseFloat((document.getElementById("heatAvg") || {}).textContent) || 0;
    runHeat(true);
    const el = document.getElementById("heatAvg");
    if (el) { const nu = parseFloat(el.textContent);
      msg.textContent = nu < oldAvg ? `Nice — down to ${nu} (was ${oldAvg}) 🎉` : `Now ${nu} — try trimming the red lines.`; }
  });
  document.getElementById("heatCopy").addEventListener("click", async () => {
    const t = document.getElementById("heatEdit").value;
    try { await navigator.clipboard.writeText(t); document.getElementById("heatMsg").textContent = "Copied ✅"; }
    catch { document.getElementById("heatEdit").select(); document.execCommand("copy"); document.getElementById("heatMsg").textContent = "Copied ✅"; }
  });
  document.getElementById("btnAI").addEventListener("click", runAI);
  document.getElementById("btnFix").addEventListener("click", runFix);
  document.getElementById("btnCareer").addEventListener("click", runCareers);
  document.getElementById("btnRecheck").addEventListener("click", () => {
    const t = (document.getElementById("fixEdit") && document.getElementById("fixEdit").value) || window._fixedText;
    if (t && t.trim()) { ta.value = t; setResumeText(t, "your REGENERATED resume (edited)"); runCheck(); }
  });
  document.getElementById("btnRegen").addEventListener("click", () => runFix());

  // video
  const vdz = document.getElementById("vdz"), vfi = document.getElementById("vfileInput");
  vdz.addEventListener("click", () => vfi.click());
  ["dragover", "dragleave", "drop"].forEach(ev => vdz.addEventListener(ev, e => {
    e.preventDefault();
    vdz.classList.toggle("drag", ev === "dragover");
    if (ev === "drop" && e.dataTransfer.files.length) runVideo(e.dataTransfer.files[0]);
  }));
  vfi.addEventListener("change", () => vfi.files[0] && runVideo(vfi.files[0]));

  // feature hub: one clear button per feature
  document.querySelectorAll(".hub-card").forEach(card => {
    card.addEventListener("click", () => {
      if (card.dataset.chat) { document.getElementById("chat-fab").click(); return; }
      if (card.dataset.route) { location.hash = card.dataset.route; return; }
      const btn = document.getElementById(card.dataset.target);
      if (!btn) return;
      if (!btn.disabled) { btn.click(); return; }
      // engine needs a resume first: go to the studio, pulse the button, say why
      location.hash = "studio";
      setTimeout(() => {
        btn.scrollIntoView({ behavior: "smooth", block: "center" });
        btn.classList.add("flash-pulse");
        setTimeout(() => btn.classList.remove("flash-pulse"), 2700);
      }, 380);
      TL.toast("Load your resume first — the “Load built-in sample” button is right there (10 seconds) ⚡", "info", 4600);
    });
  });

  // server-features modal
  document.getElementById("btnFullApp").addEventListener("click", () =>
    document.getElementById("serverModal").classList.remove("hidden"));
  document.getElementById("serverModal").addEventListener("click", e => {
    if (e.target.id === "serverModal") e.currentTarget.classList.add("hidden");
  });
  document.getElementById("closeServerModal").addEventListener("click", () =>
    document.getElementById("serverModal").classList.add("hidden"));
  document.getElementById("copyCmds").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText("cd truthlens\npip install -r requirements.txt\npython seed.py && python run.py"); document.getElementById("copyCmds").textContent = "copied ✔"; }
    catch { TL.toast("Select & copy manually", "info"); }
  });
});
