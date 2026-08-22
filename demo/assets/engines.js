
/* ============================================================
   TruthLens AI — Browser Engines (JS ports of the Python services)
   These run 100% client-side. Numerically matched against the
   Flask versions (see demo/tests/engine_test.py).
   ============================================================ */
"use strict";
const ENG = {};
if (typeof window !== "undefined") window.ENG = ENG;

/* ---------------- shared utils -------------------------------- */
const clamp01 = x => Math.max(0, Math.min(1, x));
const wordRe = /[A-Za-z][A-Za-z'\-]*/g;
const tk = text => (text.match(wordRe) || []).map(w => w.toLowerCase());
const countOcc = (hay, needle) => hay.split(needle).length - 1;
const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(a.length, 1);
const pstdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2)));};
const escReg = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function splitSentences(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    for (const part of line.split(/(?<=[.!?])\s+/)) {
      const p = part.trim();
      if (p.length > 2) out.push(p);
    }
  }
  return out;
}
const escapeHtml = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* ============================================================
   1. AI RESUME DETECTOR
   ============================================================ */
ENG.resumeAI = (() => {
  const CONNECTORS = ["furthermore","moreover","additionally","consequently","therefore",
    "thus","hence","nevertheless","nonetheless","in addition","as a result","in conclusion",
    "overall","subsequently","accordingly","in summary","notably","importantly","significantly"];
  const AI_PHRASES = ["in today's fast-paced world","in today's digital age","it is important to note",
    "it is worth noting","plays a crucial role","play a vital role","a testament to","serves as a testament",
    "delve into","delves into","navigate the complexities","the realm of","a wide array of","a plethora of",
    "leverage","utilize","utilizing","in order to","seamlessly","meticulously","spearheaded",
    "passionate about leveraging","results-driven","dynamic and results-oriented","proven track record",
    "cutting-edge","state-of-the-art","best practices","fast-paced environment","go above and beyond",
    "hit the ground running","ever-evolving","underscores the importance","highlights the importance",
    "furthermore","in essence","at its core","pivotal","landscape","foster","fostering","showcasing",
    "underscoring","commitment to excellence","drive success","excited to contribute","eager to contribute",
    "highly motivated","leveraging","data-driven","forward-thinking","transformative","deeply passionate",
    "in today's digital landscape","serves as a testament to","navigate the","keen eye for detail",
    "impactful results","dynamic skill set","fast-paced digital","cross-functional","thought leader","value-driven"];
  const PASSIVE_RE = /\b(?:is|are|was|were|be|been|being)\s+[a-z]+(?:ed|en)\b/g;

  function analyze(text) {
    const tokens = tk(text);
    const sentences = splitSentences(text);
    const n = tokens.length;
    if (n < 60 || sentences.length < 3) {
      return { ok: false, error: "Not enough text for a reliable estimate (need 60+ words and a few sentences)." };
    }
    const lens = sentences.map(s => tk(s).length || 1);
    const meanLen = mean(lens);
    const burst = lens.length > 1 ? pstdev(lens) / Math.max(meanLen, 1) : 0;
    const ttr = new Set(tokens).size / n;
    const low = text.toLowerCase();
    const connHits = CONNECTORS.reduce((s, c) => s + countOcc(low, c), 0);
    const connDensity = connHits / (n / 100);

    const phraseHits = [];
    for (const p of AI_PHRASES) {
      const c = countOcc(low, p);
      if (c) phraseHits.push({ phrase: p, count: c });
    }
    const phraseTotal = phraseHits.reduce((s, p) => s + p.count, 0);
    const phraseDensity = phraseTotal / (n / 100);
    const passiveCount = (text.toLowerCase().match(PASSIVE_RE) || []).length;
    const passiveDensity = passiveCount / (n / 100);

    const openers = sentences.map(s => (tk(s)[0] || "")).filter(Boolean);
    const freq = {};
    openers.forEach(o => freq[o] = (freq[o] || 0) + 1);
    const topOpenerRatio = openers.length ? Math.max(...Object.values(freq)) / openers.length : 0;

    const sBurst = clamp01((0.58 - burst) / 0.42);
    const sTtr = clamp01((0.55 - ttr) / 0.30);
    const sConn = clamp01((connDensity - 1.2) / 3.0);
    const sPhrase = Math.max(clamp01(phraseDensity / 1.6), clamp01(phraseHits.length / 7.0));
    const sPassive = clamp01((passiveDensity - 3.0) / 7.0);
    const sOpener = clamp01((topOpenerRatio - 0.18) / 0.40);

    const weights = { burstiness: .24, variety: .18, connectors: .13, phrases: .24, passives: .10, openers: .11 };
    const comp = { burstiness: sBurst, variety: sTtr, connectors: sConn, phrases: sPhrase, passives: sPassive, openers: sOpener };
    const weighted = Object.keys(weights).reduce((s, k) => s + comp[k] * weights[k], 0);
    const probability = Math.round(weighted * 1000) / 10;

    const signals = [
      { name: "Sentence burstiness", value: `${burst.toFixed(2)} (std/mean of sentence lengths)`, score: Math.round(sBurst * 100),
        detail: sBurst > 0.5 ? "Very uniform sentence rhythm — human writing usually varies much more in length." : "Sentence lengths vary naturally, which is typical of human writing." },
      { name: "Lexical variety", value: `${ttr.toFixed(2)} unique/total words`, score: Math.round(sTtr * 100),
        detail: sTtr > 0.5 ? "Noticeably repetitive vocabulary — a common LLM trait." : "Healthy vocabulary range for the document length." },
      { name: "Formal connectors", value: `${connDensity.toFixed(1)} per 100 words (${connHits} hits)`, score: Math.round(sConn * 100),
        detail: sConn > 0.4 ? "Dense use of transitions like 'furthermore/moreover' — LLMs lean on these heavily." : "Transition-word density looks organic." },
      { name: "LLM phrase bank", value: `${phraseTotal} matches across ${phraseHits.length} stock phrases`, score: Math.round(sPhrase * 100),
        detail: phraseHits.length ? "Phrases statistically over-represented in AI text were found, e.g. " + phraseHits.slice(0, 5).map(p => `'${p.phrase}'`).join(", ") + "." : "No stock LLM phrases detected." },
      { name: "Passive constructions", value: `${passiveDensity.toFixed(1)} per 100 words`, score: Math.round(sPassive * 100),
        detail: sPassive > 0.4 ? "Frequent passive voice — AI drafts often avoid direct actors." : "Voice usage looks normal." },
      { name: "Sentence openers", value: `${Math.round(topOpenerRatio * 100)}% of sentences start with the same word`, score: Math.round(sOpener * 100),
        detail: sOpener > 0.5 ? "Highly repetitive sentence openers." : "Sentence openings are well varied." },
    ];

    const flagged = [];
    for (const s of sentences) {
      const lowS = s.toLowerCase();
      let score = 0; const reasons = [];
      for (const p of phraseHits) if (lowS.includes(p.phrase)) { score += 0.42; reasons.push(`contains AI-associated phrase “${p.phrase}”`); }
      const first = tk(s)[0] || "";
      if (CONNECTORS.includes(first) || CONNECTORS.some(c => lowS.startsWith(c + ","))) { score += 0.22; reasons.push("opens with a formal connector"); }
      if (new RegExp(PASSIVE_RE.source).test(lowS)) { score += 0.18; reasons.push("passive construction"); }
      const ln = tk(s).length;
      if (ln >= 15 && ln <= 32) score += 0.10;
      if (score >= 0.45) flagged.push({ sentence: s.length <= 280 ? s : s.slice(0, 277) + "…", score: Math.round(Math.min(score, 1) * 100), reason: reasons.slice(0, 3).join("; ") });
    }
    flagged.sort((a, b) => b.score - a.score);

    let band, tone;
    if (probability >= 70) { band = "Strong AI-generation signals"; tone = "danger"; }
    else if (probability >= 45) { band = "Leaning AI-generated / heavily AI-assisted"; tone = "warn"; }
    else if (probability >= 25) { band = "Mixed — some formulaic passages"; tone = "neutral"; }
    else { band = "Mostly natural, human-like writing"; tone = "good"; }

    return {
      ok: true, ai_probability: probability, band, tone,
      confidence: "medium (heuristic model)" + (n < 120 ? " — low: short document" : ""),
      stats: { words: n, sentences: sentences.length, avg_sentence_len: Math.round(meanLen * 10) / 10, burstiness: +burst.toFixed(2), unique_ratio: +ttr.toFixed(2) },
      signals, phrases_found: phraseHits.slice(0, 10), flagged_sentences: flagged.slice(0, 5),
      disclaimer: "No AI-text detector is fully accurate. Treat this as a probability based on writing-style signals — human writing can look formulaic, and AI text can be edited to look natural.",
    };
  }
  // shared lexicons for ENG.heatmap (single source of truth — parity-critical)
  ENG._lex = { CONNECTORS, AI_PHRASES, PASSIVE_SRC: PASSIVE_RE.source };
  return { analyze };
})();

/* ============================================================
   1b. SENTENCE HEATMAP + HUMANIZER — exact port of
   app/services/sentence_lab.py (parity-enforced by tests)
   ============================================================ */
ENG.heatmap = (() => {
  const { CONNECTORS, AI_PHRASES, PASSIVE_SRC } = ENG._lex;
  const PASSIVE_RE = new RegExp(PASSIVE_SRC, "g");

  const GENERIC_OPENERS = [
    "as a highly motivated", "as a passionate", "i am a highly",
    "as a dedicated", "as an experienced", "as a results-driven",
    "i am writing to express", "with a proven track record",
    "as a dynamic", "being a",
  ];
  const FILLER_DROP = [
    "it is important to note that", "it is important to note", "it is worth noting that",
    "it is worth noting", "in today's fast-paced world", "in today's digital age",
    "in today's digital landscape", "in conclusion", "in essence,", "overall,",
    "furthermore,", "moreover,", "additionally,", "importantly,", "notably,",
    "in summary,", "as a result,", "consequently,", "subsequently,", "accordingly,",
    "interestingly,",
  ];
  const SWAP = [
    ["utilize", "use"], ["utilizes", "uses"], ["utilizing", "using"],
    ["utilisation", "use"], ["utilization", "use"],
    ["leverage", "use"], ["leverages", "uses"], ["leveraging", "using"],
    ["in order to", "to"], ["due to the fact that", "because"],
    ["a large number of", "many"], ["a plethora of", "many"],
    ["a wide array of", "many"], ["numerous", "many"],
    ["commence", "start"], ["demonstrate", "show"], ["demonstrates", "shows"],
    ["facilitate", "help"], ["endeavour", "try"], ["endeavor", "try"],
    ["comprehensive", "full"], ["substantial", "large"],
  ];

  const bound = phrase => new RegExp("(?<![a-z])" + escReg(phrase) + "(?![a-z])", "i");
  const hasPhrase = (low, phrase) => bound(phrase).test(low);

  // sentence splitter mirrors python: next char must be A-Z / digit / bullet / dash / quote
  function splitPy(text) {
    const out = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\s+/g, " ").trim();
      if (!line) continue;
      for (const part of line.split(/(?<=[.!?])\s+(?=[A-Z0-9\u2022\-"'])/)) {
        const p = part.trim();
        if (p.length > 2) out.push(p);
      }
    }
    return out;
  }
  ENG._lex.splitPy = splitPy;  // shared with ENG.coverLetter

  const dropFiller = text => {
    let out = text;
    for (const f of FILLER_DROP)
      out = out.replace(new RegExp("(?<![a-z])" + escReg(f) + "(?![a-z]),?\\s*", "gi"), "");
    return out;
  };
  const swapWords = text => {
    let out = text;
    for (const [old, nu] of SWAP)
      out = out.replace(bound(old) === null ? /$^/g : new RegExp("(?<![a-z])" + escReg(old) + "(?![a-z])", "gi"),
        m => (m.charAt(0) === m.charAt(0).toUpperCase() && /[A-Za-z]/.test(m.charAt(0))
              ? nu.charAt(0).toUpperCase() + nu.slice(1) : nu));
    return out;
  };
  const cap = t => { t = t.trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };

  function scoreSentence(sent, ctx) {
    const low = sent.toLowerCase();
    const words = tk(sent);
    const wl = words.length;
    const cues = [];
    let hits = 0;

    let stock = [], filler = [];
    for (const p of AI_PHRASES) {
      if (!hasPhrase(low, p)) continue;
      if (FILLER_DROP.includes(p)) filler.push(p); else stock.push(p);
    }
    for (const f of FILLER_DROP)
      if (hasPhrase(low, f) && !filler.includes(f)) filler.push(f);
    if (filler.length) {
      cues.push({ kind: "filler", cue: `throat-clearing opener: \u201c${filler[0]}\u201d`,
                  fix: "delete it and open with the actual fact" });
      hits += 26;
    }
    if (stock.length) {
      cues.push({ kind: "stock", cue: `stock LLM phrase: \u201c${stock[0]}\u201d`,
                  fix: `swap \u201c${stock[0]}\u201d for the plain word or a concrete detail` });
      hits += 24;
      if (stock.length > 1) hits += 10;
    }
    const conn = CONNECTORS.find(c => low.startsWith(c + " ") || low.startsWith(c + ","));
    if (conn) {
      cues.push({ kind: "connector", cue: `formal connector opener \u201c${conn}\u201d`,
                  fix: "drop the connector or move the point earlier" });
      hits += 14;
    }
    const passives = low.match(PASSIVE_RE) || [];
    if (passives.length) {
      cues.push({ kind: "passive", cue: `passive voice: \u201c${passives[0]}\u201d`,
                  fix: "flip to active \u2014 name who did it" });
      hits += 16;
    }
    if (ctx.burstiness < 0.35 && wl >= 8 && Math.abs(wl - ctx.mean_len) <= 3) {
      cues.push({ kind: "rhythm", cue: "same-length rhythm as its neighbors",
                  fix: "vary it: merge two ideas or split one" });
      hits += 12;
    }
    if (wl > 30) {
      cues.push({ kind: "runon", cue: `${wl}-word run-on`,
                  fix: "split into two sentences at the natural break" });
      hits += 8;
    }
    const gen = GENERIC_OPENERS.find(g => low.startsWith(g));
    if (gen) {
      cues.push({ kind: "generic", cue: `generic opener \u201c${gen}\u201d`,
                  fix: "lead with the role + one number instead" });
      hits += 18;
    }
    const swapHit = SWAP.find(([old]) => hasPhrase(low, old));
    if (swapHit) {
      cues.push({ kind: "buzzword", cue: `jargon: \u201c${swapHit[0]}\u201d`,
                  fix: `\u201c${swapHit[1]}\u201d reads more human` });
      hits += 6;
    }
    if (/\d/.test(sent) && /\b(I|my|we|our)\b/.test(sent)) hits -= 14;
    if (wl <= 6) hits -= 6;
    const score = Math.max(4, Math.min(97, 12 + hits));
    const tone = score >= 55 ? "high" : score >= 30 ? "mid" : "low";
    return { score, tone, cues };
  }

  function humanizeSentence(sent, entry) {
    let out = sent;
    const why = [];
    const dropped = dropFiller(out);
    if (dropped !== out) { out = cap(dropped); why.push("deleted filler opener"); }
    const swapped = swapWords(out);
    if (swapped !== out) { out = swapped; why.push("simplified jargon"); }
    const kinds = new Set(entry.cues.map(c => c.kind));
    if (kinds.has("passive")) why.push("passive flagged \u2014 rewrite actively, e.g. start with [who did it]");
    if ((kinds.has("rhythm") || kinds.has("runon")) && out.length > 150) {
      const hi = out.length - 40;
      let cut = -1;
      for (let i = Math.min(hi, out.length - 5); i >= 60; i--)
        if (out.slice(i, i + 5) === " and ") { cut = i; break; }
      if (cut > 0 && cut < hi) {
        out = out.slice(0, cut).replace(/[ .]+$/, "") + ". " + cap(out.slice(cut + 5));
        why.push("split the run-on");
      }
    }
    if (entry.score >= 55 && !kinds.has("filler") && !kinds.has("stock") && !kinds.has("passive"))
      why.push("add one specific only you know \u2014 [a number, a name, a date]");
    return [out, why];
  }

  function analyze(text) {
    const cleaned = (text || "").trim();
    const sentences = splitPy(cleaned);
    if (tk(cleaned).length < 40 || sentences.length < 3)
      return { ok: false, error: "Paste more text (40+ words, a few sentences) for a sentence heatmap." };

    const lens = sentences.map(s => tk(s).length);
    const meanLen = mean(lens);
    const stdLen = pstdev(lens);
    const ctx = { mean_len: meanLen, burstiness: stdLen / Math.max(meanLen, 1) };

    const out = sentences.map(s => {
      const r = scoreSentence(s, ctx);
      return { text: s, score: r.score, tone: r.tone, cues: r.cues };
    });
    const flagged = out.filter(e => e.score >= 30);
    const avg = Math.round(mean(out.map(e => e.score)) * 10) / 10;
    let band, tone;
    if (avg >= 45) { band = "Reads strongly AI-typical \u2014 personalize the red lines first"; tone = "danger"; }
    else if (avg >= 25) { band = "Mix of human and machine-flavored lines"; tone = "warn"; }
    else { band = "Mostly natural rhythm and specifics"; tone = "good"; }

    const changes = [], rewritten = [];
    for (const e of out) {
      if (e.score >= 30) {
        const [ns, why] = humanizeSentence(e.text, e);
        if (ns !== e.text || why.length)
          changes.push({ before: e.text, after: ns, why, applied: ns !== e.text });
        rewritten.push(ns);
      } else rewritten.push(e.text);
    }

    return {
      ok: true,
      sentences: out,
      stats: { sentences: out.length, flagged: flagged.length, avg_ai_look: avg,
               clean_pct: Math.round(100 * (out.length - flagged.length) / out.length) },
      band, tone, avg, changes,
      humanized_text: rewritten.join("\n"),
      applied_count: changes.filter(c => c.applied).length,
      honesty_note: "This humanizer deletes filler, swaps jargon and suggests active voice \u2014 it never "
        + "invents facts: fill in [bracketed] specifics truthfully. A lower score afterwards "
        + "means the text sounds more like YOU, not that any detector is 'beaten' \u2014 "
        + "no tool can or should promise that.",
    };
  }
  return { analyze };
})();


/* ============================================================
   2. RESUME QUALITY CHECKER
   ============================================================ */
ENG.checker = (() => {
  const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/;
  const PHONE_RE = /(\+?\d[\d\s().-]{7,}\d)/;
  const LINK_RE = /(linkedin\.com|github\.com|portfolio|behance\.net|dribbble\.com|kaggle\.com)/i;
  const SECTION_ALIASES = {
    summary: ["summary", "objective", "profile", "about me"],
    experience: ["experience", "work experience", "employment history", "work history", "professional experience", "internship"],
    education: ["education", "academic", "qualification"],
    skills: ["skills", "technical skills", "core competencies", "technologies"],
    projects: ["projects", "personal projects", "academic projects"],
    certifications: ["certifications", "certificates", "courses", "licenses"],
  };
  const WEAK_OPENERS = [["responsible for", "Spearheaded"], ["duties included", "Delivered"],
    ["worked on", "Engineered"], ["helped with", "Contributed to"], ["assisted with", "Supported"],
    ["in charge of", "Led"], ["tasked with", "Owned"], ["participated in", "Contributed to"], ["was involved in", "Drove"]];
  const BUZZWORDS = ["team player", "hard worker", "hardworking", "go-getter", "synergy",
    "think outside the box", "detail-oriented", "self-starter", "people person",
    "dynamic individual", "fast learner", "results-driven", "go above and beyond"];
  const COMMON_TYPOS = {recieve:"receive",recieved:"received",acheive:"achieve",acheived:"achieved",
    managment:"management",mangement:"management",experiance:"experience",expereince:"experience",
    enviroment:"environment",responsability:"responsibility",responsibilites:"responsibilities",
    developement:"development",devlopment:"development",maintainance:"maintenance",occured:"occurred",
    seperate:"separate",definately:"definitely",accomodate:"accommodate",begining:"beginning",
    beleive:"believe",calender:"calendar",collegue:"colleague",comming:"coming",commited:"committed",
    comittee:"committee",completly:"completely",concious:"conscious",curriculam:"curriculum",
    existance:"existence",finaly:"finally",goverment:"government",grammer:"grammar",greatful:"grateful",
    independant:"independent",knowlege:"knowledge",liason:"liaison",millenium:"millennium",
    neccessary:"necessary",noticable:"noticeable",occassion:"occasion",posession:"possession",
    prefered:"preferred",publically:"publicly",recomend:"recommend",refering:"referring",
    remeber:"remember",sucessful:"successful",sucess:"success",techincal:"technical",tendancy:"tendency",
    tommorrow:"tomorrow",truely:"truly",untill:"until",wierd:"weird",writting:"writing",
    analize:"analyze",buisness:"business",carreer:"career",collabration:"collaboration",desgin:"design",
    devolped:"developed",engenieer:"engineer",enginering:"engineering",fucntion:"function",
    implmented:"implemented",langauge:"language",manged:"managed",paralell:"parallel",
    perfomance:"performance",porgramming:"programming",preformance:"performance",proffessional:"professional",
    progamming:"programming",projetcs:"projects",relevent:"relevant",reponsibilities:"responsibilities",
    ressource:"resource",skils:"skills",sofware:"software",soltuion:"solution",strenths:"strengths",
    teh:"the",univeristy:"university"};
  const ACTION_VERBS = new Set(["led","built","developed","designed","launched","created","improved",
    "reduced","increased","managed","engineered","delivered","automated","optimized","implemented",
    "spearheaded","drove","achieved","orchestrated","streamlined","architected","mentored","initiated",
    "negotiated","resolved","scaled"]);
  const WEAK_SET = new Set(WEAK_OPENERS.map(w => w[0]).concat(["responsible","worked","helped","duties","assisted","tasked"]));
  const DATE_PATTERNS = [/\b\d{1,2}\/\d{4}\b/, /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}/i, /\b\d{4}\s*[-–]\s*(\d{4}|present|current)/i];

  function bulletLines(text) {
    const lines = text.split(/\r?\n/).map(l => l.trim());
    let bullets = lines.filter(l => /^[•\-\*▪◦o►»]+\s/.test(l) || l.startsWith("– ") || l.startsWith("— "));
    if (!bullets.length) {
      bullets = lines.filter(l => {
        const words = l.split(/\s+/).filter(Boolean);
        if (words.length <= 4 || words.length > 40) return false;
        const first = words[0].replace(/[,.]/g, "").toLowerCase();
        return ACTION_VERBS.has(first) || WEAK_SET.has(first);
      });
    }
    return bullets;
  }

  function check(text, meta = {}) {
    const issues = [];
    const words = text.split(/\s+/).filter(Boolean);
    const n = words.length;
    if (n < 50) return { ok: false, error: "Too little text to evaluate (under 50 words)." };
    const lower = " " + text.toLowerCase() + " ";
    const sentences = splitSentences(text).filter(s => s.length > 3);
    const bullets = bulletLines(text);

    const add = (severity, category, message, suggestion, excerpt, deduct) =>
      issues.push({ severity, category, message, suggestion, excerpt: excerpt || null, deduct });

    // ---- Contact
    if (!EMAIL_RE.test(text)) add("high", "Contact", "No email address detected.", "Add a professional email (firstname.lastname@…) near the top.", null, 9);
    else if (/@(gmail|yahoo|hotmail|outlook)\./i.test(text) && /(\d{4,}|cool|cute|rock|dude|babe|angel|love)/i.test((text.split("@")[0] || "").slice(-40)))
      add("low", "Contact", "Email handle may read as unprofessional.", "Consider a simple name-based email address.", null, 2);
    if (!PHONE_RE.test(text)) add("high", "Contact", "No phone number detected.", "Add a phone number with country code.", null, 7);
    if (!LINK_RE.test(text)) add("medium", "Contact", "No LinkedIn / portfolio / GitHub link found.", "Recruiters expect at least a LinkedIn URL in the header.", null, 4);
    const contactScore = Math.max(0, 25 - issues.filter(i => i.category === "Contact").reduce((s, i) => s + i.deduct, 0));

    // ---- Sections
    const found = {};
    for (const [sec, aliases] of Object.entries(SECTION_ALIASES))
      found[sec] = aliases.some(a => new RegExp(`\\b${escReg(a)}\\b`).test(lower));
    for (const sec of ["summary", "experience", "education", "skills"])
      if (!found[sec]) {
        const w = (sec === "experience" || sec === "skills") ? 6 : 5;
        add("high", "Structure", `Missing section: “${sec[0].toUpperCase() + sec.slice(1)}”.`, `Add a clearly-labelled ${sec[0].toUpperCase() + sec.slice(1)} heading — ATS parsers look for it.`, null, w);
      }
    if (!found.experience && !found.projects)
      add("medium", "Structure", "Neither Experience nor Projects section found.", "Freshers should include Projects; professionals need Experience.", null, 4);
    const structureScore = Math.max(0, 25 - issues.filter(i => i.category === "Structure").reduce((s, i) => s + i.deduct, 0));

    // ---- Language
    for (const [typo, fix] of Object.entries(COMMON_TYPOS)) {
      const hits = (lower.match(new RegExp(`\\b${typo}\\b`, "g")) || []).length;
      for (let k = 0; k < Math.min(hits, 2); k++)
        add("high", "Language", `Spelling: “${typo}” should be “${fix}”.`, `Correct to “${fix}”.`, typo, 3);
    }
    const repeated = [...lower.matchAll(/\b([A-Za-z]{3,})\s+\1\b/g)].map(m => m[1]);
    new Set(repeated).forEach(w => add("medium", "Language", `Repeated word: “${w} ${w}”.`, "Remove the duplicate word.", `${w} ${w}`, 3));
    if (text.includes("  ") || text.includes("\t")) add("low", "Language", "Double spaces or tabs found.", "Normalize whitespace — some ATS parsers strip layout unpredictably.", null, 2);
    const lowerStarts = sentences.filter(s => /^[a-z]/.test(s) && s.split(/\s+/).length > 4);
    lowerStarts.slice(0, 2).forEach(s => add("medium", "Language", "Sentence starts with a lowercase letter.", "Capitalize sentence beginnings.", s.slice(0, 60), 2));
    const longSents = sentences.filter(s => s.split(/\s+/).length > 38);
    longSents.slice(0, 2).forEach(s => add("medium", "Language", `Run-on sentence (${s.split(/\s+/).length} words).`, "Split into two shorter sentences for readability.", s.slice(0, 70), 2));
    const languageScore = Math.max(0, 25 - Math.min(25, issues.filter(i => i.category === "Language").reduce((s, i) => s + i.deduct, 0)));

    // ---- Impact
    const firstPerson = (text.match(/\b(I|me|my|mine|myself)\b/g) || []).length;
    if (firstPerson > 3) add("medium", "Impact", `First-person pronouns used ${firstPerson} times.`, "Resumes read stronger without 'I / my' — lead with action verbs.", null, 4);
    let weakHits = [];
    for (const [phrase, strong] of WEAK_OPENERS)
      if (new RegExp(`(^|[\\n•\\-\\*])\\s*${escReg(phrase)}`, "i").test(text)) weakHits.push([phrase, strong]);
    weakHits.slice(0, 6).forEach(([phrase, strong]) =>
      add("medium", "Impact", `Weak bullet opener: “${phrase[0].toUpperCase() + phrase.slice(1)} …”.`, `Start with a strong verb like “${strong}” and add a measurable outcome.`, null, 2));
    const buzzHits = BUZZWORDS.filter(b => new RegExp(`\\b${escReg(b)}\\b`, "i").test(text));
    if (buzzHits.length >= 2) add("low", "Impact", "Buzzword clichés found: " + buzzHits.slice(0, 4).join(", ") + ".", "Replace adjectives with evidence (numbers, outcomes).", null, 3);
    let qPct = 0;
    if (bullets.length) {
      const quantified = bullets.filter(b => /\d/.test(b)).length;
      qPct = Math.round(100 * quantified / bullets.length);
      if (qPct < 20) add("high", "Impact", `Only ${qPct}% of bullet points contain a number or metric.`, "Quantify impact: %, time saved, revenue, users, scale.", null, 8);
    } else add("medium", "Impact", "No clear bullet points detected.", "Use • bullets under each role/project — walls of text lose recruiters.", null, 6);
    if (![...ACTION_VERBS].some(v => lower.includes(v)))
      add("medium", "Impact", "Few strong action verbs detected.", "Open bullets with verbs like Led, Built, Automated, Optimized.", null, 4);
    const kinds = new Set();
    DATE_PATTERNS.forEach((p, i) => { if (p.test(text)) kinds.add(i); });
    if (kinds.size > 1) add("low", "Impact", "Inconsistent date formats (e.g. 03/2023 vs Mar 2023).", "Pick one format (recommended: “Mar 2023 – Jun 2024”) everywhere.", null, 2);
    const impactScore = Math.max(0, 15 - issues.filter(i => i.category === "Impact").reduce((s, i) => s + i.deduct, 0));

    // ---- ATS (browser demo can't see tables/images — those come from the server)
    if (meta.tables) add("high", "ATS", `Document uses ${meta.tables} table(s).`, "Many ATS parsers scramble tables — use simple single-column layout.", null, 6);
    if (meta.images) add("medium", "ATS", `Document embeds ${meta.images} image(s)/shape(s).`, "Logos/photos/text-boxes are often invisible to ATS parsers.", null, 4);
    if (meta.header_footer_text) add("medium", "ATS", "Text found in page header/footer.", "Move contact details out of headers/footers into the body.", null, 4);
    if (n < 150) add("medium", "ATS", "Resume is very thin (< 150 words).", "Flesh out experience, projects and skills with specifics.", null, 4);
    else if (n > 1100) add("low", "ATS", "Resume may exceed 2 pages.", "Trim to the most relevant, recent achievements.", null, 3);
    const atsScore = Math.max(0, 10 - issues.filter(i => i.category === "ATS").reduce((s, i) => s + i.deduct, 0));

    const categories = { Contact: contactScore, "Structure & Sections": structureScore, "Language & Mechanics": languageScore, "Impact & Style": impactScore, "ATS Compatibility": atsScore };
    const score = Math.max(0, Math.min(100, Math.round(Object.values(categories).reduce((a, b) => a + b, 0))));
    const grade = score >= 90 ? "A+" : score >= 85 ? "A" : score >= 78 ? "B+" : score >= 68 ? "B" : score >= 55 ? "C" : "D";
    const sevRank = { high: 0, medium: 1, low: 2 };
    issues.sort((a, b) => (sevRank[a.severity] - sevRank[b.severity]) || (b.deduct - a.deduct));

    return {
      ok: true, score, grade,
      categories: {
        Contact: { score: contactScore, max: 25 },
        "Structure & Sections": { score: structureScore, max: 25 },
        "Language & Mechanics": { score: languageScore, max: 25 },
        "Impact & Style": { score: impactScore, max: 15 },
        "ATS Compatibility": { score: atsScore, max: 10 },
      },
      issues,
      sections_found: Object.entries(found).filter(([, v]) => v).map(([k]) => k),
      stats: { words: n, sentences: sentences.length, bullets: bullets.length, quantified_pct: qPct, pages_est: Math.max(1, Math.round(n / 450)) },
    };
  }
  return { check, WEAK_OPENERS, COMMON_TYPOS, SECTION_ALIASES };
})();

/* ============================================================
   3. RESUME FIXER
   ============================================================ */
ENG.fixer = (() => {
  const WEAK_OPENERS = ENG.checker.WEAK_OPENERS;
  const COMMON_TYPOS = ENG.checker.COMMON_TYPOS;
  const SECTION_ALIASES = ENG.checker.SECTION_ALIASES;
  const VERB_POOL = ["Spearheaded", "Engineered", "Orchestrated", "Delivered", "Optimized", "Automated", "Designed", "Launched", "Streamlined", "Architected", "Accelerated", "Drove"];
  const GERUND_MAP = { building: "Built", improving: "Improved", testing: "Tested", managing: "Managed", developing: "Developed", creating: "Created", writing: "Wrote", maintaining: "Maintained", designing: "Designed", implementing: "Implemented", leading: "Led", training: "Trained", analyzing: "Analyzed", analysing: "Analysed", handling: "Handled", coordinating: "Coordinated", supporting: "Supported", working: "Drove", using: "Utilized", making: "Made", running: "Ran", fixing: "Fixed", optimizing: "Optimized", automating: "Automated", driving: "Drove", launching: "Launched", mentoring: "Mentored", reviewing: "Reviewed", documenting: "Documented", deploying: "Deployed", monitoring: "Monitored", assisting: "Assisted", conducting: "Conducted", preparing: "Prepared" };
  const ACRONYMS = { api: "API", apis: "APIs", rest: "REST", sql: "SQL", html: "HTML", css: "CSS", ui: "UI", ux: "UX", aws: "AWS", gst: "GST", hr: "HR", crm: "CRM", seo: "SEO", erp: "ERP", kpi: "KPI", saas: "SaaS", "ci/cd": "CI/CD", ml: "ML", ai: "AI" };
  const TECH_CASING = { mysql: "MySQL", postgresql: "PostgreSQL", mongodb: "MongoDB", javascript: "JavaScript", typescript: "TypeScript", python: "Python", opencv: "OpenCV", pytorch: "PyTorch", tensorflow: "TensorFlow", github: "GitHub", linkedin: "LinkedIn", nodejs: "Node.js", "scikit-learn": "scikit-learn", powerpoint: "PowerPoint", java: "Java", react: "React", angular: "Angular", vue: "Vue", flask: "Flask", django: "Django", docker: "Docker", git: "Git", linux: "Linux", kubernetes: "Kubernetes", numpy: "NumPy", excel: "Excel", tally: "Tally", figma: "Figma", matlab: "MATLAB", autocad: "AutoCAD", photoshop: "Photoshop", illustrator: "Illustrator" };
  const SECTION_TEMPLATES = {
    summary: "SUMMARY\n[2–3 lines: your role, years of experience, and 1 headline achievement with a number.]",
    experience: "EXPERIENCE\nJob Title — Company, City\nMon YYYY – Mon YYYY\n• [Achievement with a metric — what you did + the measurable result]",
    education: "EDUCATION\nDegree, Major — University Name\nYYYY – YYYY | GPA / Percentage",
    skills: "SKILLS\n[6–10 comma-separated skills, grouped: e.g. Languages: Python, SQL | Tools: Git, Docker]",
    projects: "PROJECTS\nProject Name — tech stack\n• [What it does, your contribution, one measurable outcome]",
  };

  function polishCasing(text) {
    return text.replace(/\b[A-Za-z][A-Za-z./+\-]*\b/g, w => {
      const lw = w.toLowerCase();
      return TECH_CASING[lw] || ACRONYMS[lw] || w;
    });
  }

  function fixLine(line, changes) {
    const original = line;
    let out = line.replace(/[ \t]{2,}/g, " ");
    out = out.replace(/\b([A-Za-z]{3,})\s+\1\b/gi, "$1");
    for (const [typo, fix] of Object.entries(COMMON_TYPOS))
      out = out.replace(new RegExp(`\\b${typo}\\b`, "gi"), fix);
    out = polishCasing(out);
    if (/^[a-z]/.test(out) && out.split(/\s+/).length > 3 && !/^[•\-\*]/.test(out))
      out = out[0].toUpperCase() + out.slice(1);
    if (out !== original) changes.push({ type: "mechanics", before: original.trim(), after: out.trim() });
    return out;
  }

  let verbIdx = 0;
  function rewriteBullet(line, changes) {
    const m = line.match(/^([•\-\*▪◦]+\s*)/);
    const prefix = m ? m[1] : "";
    const stripped = m ? line.slice(m[1].length) : line;
    const low = stripped.toLowerCase();
    for (const [phrase, strong] of WEAK_OPENERS) {
      if (low.startsWith(phrase)) {
        const remainder = stripped.slice(phrase.length).trim();
        const words = remainder.split(/\s+/, 2);
        const restAll = remainder.split(/\s+/);
        const first = (restAll.shift() || "").toLowerCase().replace(/[,.]/g, "");
        const rest = restAll.join(" ");
        let neu;
        if (GERUND_MAP[first]) neu = `${prefix || "• "}${GERUND_MAP[first]} ${rest}`.trim();
        else {
          const verb = ["Spearheaded", "Delivered", "Led", "Owned", "Drove"].includes(strong) ? VERB_POOL[verbIdx++ % VERB_POOL.length] : strong;
          neu = `${prefix || "• "}${verb} ${remainder}`;
        }
        neu = polishCasing(neu);
        if (!/[.!?]$/.test(neu.trim())) neu = neu.trim() + ".";
        changes.push({ type: "rewrite", before: line.trim(), after: neu.trim() });
        return [neu, true];
      }
    }
    if ((prefix || /^[•\-\*]/.test(line.trim())) && stripped.split(/\s+/).length > 4 && !/[.!?]$/.test(stripped.trim())) {
      const neu = line.trim() + ".";
      changes.push({ type: "punctuation", before: line.trim(), after: neu });
      return [neu, true];
    }
    return [line, false];
  }

  function fix(text) {
    verbIdx = 0;
    const changes = [];
    const fixedLines = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) { fixedLines.push(""); continue; }
      const [rewritten, changed] = rewriteBullet(line, changes);
      fixedLines.push(changed ? rewritten : fixLine(line, changes));
    }
    let fixedText = fixedLines.join("\n");
    const lower = fixedText.toLowerCase();
    const addedSections = [];
    for (const sec of ["summary", "experience", "education", "skills"]) {
      const present = SECTION_ALIASES[sec].some(a => new RegExp(`\\b${escReg(a)}\\b`).test(lower));
      if (!present) {
        fixedText += "\n\n" + SECTION_TEMPLATES[sec] + "\n";
        addedSections.push(sec[0].toUpperCase() + sec.slice(1));
        changes.push({ type: "section", before: `(missing ${sec[0].toUpperCase() + sec.slice(1)} section)`, after: `Added a ${sec[0].toUpperCase() + sec.slice(1)} section with fill-in template.` });
      }
    }
    return {
      ok: true, changes: changes.slice(0, 40), change_count: changes.length,
      sections_added: addedSections, corrected_text: fixedText,
      note: "Sections marked [in brackets] are templates — replace them with your real details before submitting anywhere. DOCX/PDF exports run on the Flask server (python run.py); here you get a .txt download.",
    };
  }
  return { fix, SECTION_TEMPLATES };
})();

/* ============================================================
   4. CAREER MATCHER + JOBS
   ============================================================ */
ENG.careers = (() => {
  const FIELDS = {
    "Software Engineering": { skills: ["python","java","javascript","typescript","c++","c#","go","react","node","node.js","angular","vue","flask","django","spring","sql","mysql","postgresql","mongodb","git","rest","api","microservices","data structures","algorithms","oop","html","css","redis","graphql"], edu: ["computer science","b.tech","b.e.","mca","bca","software","information technology","cse","it"], blurb: "Building web, mobile & backend systems end to end." },
    "Data Science & AI": { skills: ["python","machine learning","deep learning","pandas","numpy","scikit-learn","sklearn","tensorflow","pytorch","keras","nlp","computer vision","statistics","sql","tableau","power bi","data analysis","data visualization","matplotlib","excel","regression","classification","llm","transformers","opencv"], edu: ["statistics","mathematics","data science","computer science","economics","physics","m.tech"], blurb: "Turning data into models, predictions & decisions." },
    "Cloud & DevOps": { skills: ["aws","azure","gcp","docker","kubernetes","terraform","jenkins","ci/cd","linux","bash","ansible","helm","monitoring","prometheus","grafana","networking","devops","serverless","lambda","ec2","s3"], edu: ["computer science","information technology","electronics"], blurb: "Automating infrastructure, deployments & reliability." },
    "Cybersecurity": { skills: ["network security","penetration testing","ethical hacking","siem","firewall","cryptography","owasp","vulnerability","incident response","soc","kali","wireshark","burp suite","security","compliance","iam"], edu: ["computer science","information technology","cyber security"], blurb: "Defending systems, networks & data from attackers." },
    "Product Management": { skills: ["product management","roadmap","agile","scrum","jira","stakeholder","user research","a/b testing","analytics","requirements","prioritization","market research","kpi","product strategy","wireframing","sql"], edu: ["business","mba","engineering","economics","marketing"], blurb: "Owning the 'what' and 'why' of products users love." },
    "UI/UX Design": { skills: ["figma","sketch","adobe xd","photoshop","illustrator","wireframing","prototyping","user research","usability","design systems","typography","ui design","ux design","interaction design","html","css"], edu: ["design","fine arts","hci","communication design"], blurb: "Designing intuitive, beautiful digital experiences." },
    "Digital Marketing": { skills: ["seo","sem","google ads","facebook ads","social media","content marketing","email marketing","copywriting","analytics","google analytics","branding","campaign","marketing","influencer","crm","hubspot"], edu: ["marketing","business","mass communication","mba","english"], blurb: "Growing brands through channels, content & data." },
    "Finance & Accounting": { skills: ["accounting","tally","gst","excel","financial modeling","auditing","taxation","sap","quickbooks","budgeting","financial analysis","valuation","ifrs","gaap","payroll","accounts payable","reconciliation"], edu: ["commerce","b.com","m.com","mba finance","ca","cfa","accounting"], blurb: "Managing money, compliance & financial insight." },
    "Mechanical & Core Engineering": { skills: ["autocad","solidworks","catia","ansys","matlab","cad","cam","manufacturing","thermodynamics","gd&t","cnc","hvac","plc","embedded","iot","maintenance","six sigma","lean","quality"], edu: ["mechanical","electrical","civil","electronics","mechatronics","automobile","production"], blurb: "Designing & building the physical engineered world." },
    "HR & Operations": { skills: ["recruitment","talent acquisition","onboarding","payroll","hris","employee engagement","training","performance management","labor law","sourcing","hr","operations","vendor management","process improvement"], edu: ["human resources","mba hr","psychology","business"], blurb: "Hiring, developing & supporting great teams." },
    "Business & Data Analytics": { skills: ["excel","sql","power bi","tableau","analytics","reporting","dashboards","python","r","statistics","forecasting","business analysis","requirements gathering","sap","data analysis","mis"], edu: ["business","commerce","economics","statistics","mba","bba"], blurb: "Answering business questions with data." },
    "Teaching & EdTech": { skills: ["teaching","curriculum","lesson planning","classroom management","tutoring","training","e-learning","lms","content development","assessment","mentoring","public speaking","subject matter"], edu: ["education","b.ed","m.ed","english","mathematics","science"], blurb: "Teaching, training & building learning products." },
  };
  const JOBS = [
    { title: "Python Backend Developer", company: "TechNova Solutions", field: "Software Engineering", location: "Ludhiana, Punjab", skills: "python, flask, mysql, rest, api, docker, git", salary: "₹4–7 LPA" },
    { title: "Full-Stack Developer (MERN)", company: "PixelForge Labs", field: "Software Engineering", location: "Remote", skills: "javascript, react, node.js, mongodb, html, css, git", salary: "₹6–11 LPA" },
    { title: "Java Developer – Fresher", company: "Infosom IT Park", field: "Software Engineering", location: "Chandigarh", skills: "java, spring, sql, oop, data structures", salary: "₹3.5–5 LPA" },
    { title: "Mobile App Developer (Flutter)", company: "BrightStack", field: "Software Engineering", location: "Mohali", skills: "flutter, dart, firebase, api, git", salary: "₹5–8 LPA" },
    { title: "Junior Data Analyst", company: "InsightGrid Analytics", field: "Data Science & AI", location: "Ludhiana, Punjab", skills: "python, pandas, sql, excel, data visualization", salary: "₹4–6 LPA" },
    { title: "Machine Learning Intern", company: "NeuralWorks AI", field: "Data Science & AI", location: "Remote", skills: "python, machine learning, scikit-learn, numpy, statistics", salary: "₹25k/mo stipend" },
    { title: "Computer Vision Engineer", company: "Visionary Systems", field: "Data Science & AI", location: "Bengaluru", skills: "python, opencv, deep learning, pytorch, computer vision", salary: "₹9–15 LPA" },
    { title: "Data Scientist – NLP", company: "LinguaTech", field: "Data Science & AI", location: "Gurugram", skills: "python, nlp, transformers, llm, tensorflow, sql", salary: "₹12–18 LPA" },
    { title: "DevOps Engineer", company: "CloudKraft", field: "Cloud & DevOps", location: "Noida", skills: "aws, docker, kubernetes, ci/cd, jenkins, linux, terraform", salary: "₹8–13 LPA" },
    { title: "AWS Cloud Support Associate", company: "SkyServe", field: "Cloud & DevOps", location: "Remote", skills: "aws, linux, networking, ec2, s3, monitoring", salary: "₹4.5–7 LPA" },
    { title: "Security Analyst (SOC)", company: "ShieldCore", field: "Cybersecurity", location: "Pune", skills: "siem, incident response, security, networking, soc", salary: "₹5–8 LPA" },
    { title: "Ethical Hacker – Junior", company: "PenTest Wizards", field: "Cybersecurity", location: "Remote", skills: "penetration testing, kali, burp suite, owasp, vulnerability", salary: "₹6–9 LPA" },
    { title: "Associate Product Manager", company: "Zylo Products", field: "Product Management", location: "Bengaluru", skills: "product management, agile, jira, user research, analytics, sql", salary: "₹10–16 LPA" },
    { title: "Business Analyst", company: "ConsultEdge", field: "Business & Data Analytics", location: "Ludhiana, Punjab", skills: "excel, sql, requirements gathering, reporting, dashboards, analytics", salary: "₹4.5–7 LPA" },
    { title: "UI/UX Designer", company: "DesignDen Studio", field: "UI/UX Design", location: "Mohali", skills: "figma, wireframing, prototyping, ui design, ux design", salary: "₹4–8 LPA" },
    { title: "Graphic & Brand Designer", company: "Inkwell Media", field: "UI/UX Design", location: "Ludhiana, Punjab", skills: "photoshop, illustrator, typography, branding, figma", salary: "₹3–5 LPA" },
    { title: "Digital Marketing Executive", company: "GrowthMint", field: "Digital Marketing", location: "Ludhiana, Punjab", skills: "seo, google ads, social media, content marketing, analytics", salary: "₹3–5 LPA" },
    { title: "SEO Specialist", company: "RankRise", field: "Digital Marketing", location: "Remote", skills: "seo, sem, google analytics, content marketing, copywriting", salary: "₹4–6.5 LPA" },
    { title: "Accounts Executive", company: "Punjab Agro Corp", field: "Finance & Accounting", location: "Ludhiana, Punjab", skills: "accounting, tally, gst, excel, reconciliation", salary: "₹2.8–4 LPA" },
    { title: "Financial Analyst", company: "VedaCap Advisors", field: "Finance & Accounting", location: "Mumbai", skills: "financial modeling, valuation, excel, financial analysis", salary: "₹7–12 LPA" },
    { title: "Design Engineer (CAD)", company: "PrecisionParts Ltd", field: "Mechanical & Core Engineering", location: "Ludhiana, Punjab", skills: "autocad, solidworks, gd&t, manufacturing, catia", salary: "₹3.5–6 LPA" },
    { title: "Maintenance Engineer", company: "Kasturi Mills", field: "Mechanical & Core Engineering", location: "Ludhiana, Punjab", skills: "maintenance, plc, mechanical, lean, quality", salary: "₹3.2–5 LPA" },
    { title: "Embedded Systems Engineer", company: "CircuitBay", field: "Mechanical & Core Engineering", location: "Noida", skills: "embedded, iot, c++, matlab, electronics", salary: "₹5–9 LPA" },
    { title: "HR Recruiter", company: "TalentBridge", field: "HR & Operations", location: "Ludhiana, Punjab", skills: "recruitment, talent acquisition, sourcing, onboarding", salary: "₹3–4.5 LPA" },
    { title: "Operations Executive", company: "SwiftLogix", field: "HR & Operations", location: "Delhi NCR", skills: "operations, vendor management, process improvement, excel", salary: "₹3.5–5.5 LPA" },
    { title: "Math Tutor (Online)", company: "LearnLoop EdTech", field: "Teaching & EdTech", location: "Remote", skills: "teaching, mathematics, tutoring, curriculum, public speaking", salary: "₹400/hr" },
    { title: "Instructional Designer", company: "SkillSprout", field: "Teaching & EdTech", location: "Remote", skills: "e-learning, content development, lms, curriculum, assessment", salary: "₹5–8 LPA" },
  ];

  function hasWord(lower, term) {
    // manual boundary check (no lookbehind dependency)
    let idx = 0;
    const l = term.toLowerCase();
    while ((idx = lower.indexOf(l, idx)) !== -1) {
      const before = idx === 0 ? " " : lower[idx - 1];
      const after = idx + l.length >= lower.length ? " " : lower[idx + l.length];
      const badBefore = /[A-Za-z0-9+#.]/.test(before);
      const badAfter = /[A-Za-z0-9+#]/.test(after);
      if (!badBefore && !badAfter) return true;
      idx += l.length;
    }
    return false;
  }

  function extractSkills(text) {
    const low = " " + text.toLowerCase() + " ";
    const found = new Set();
    for (const spec of Object.values(FIELDS))
      for (const skill of spec.skills)
        if (hasWord(low, skill)) found.add(skill);
    return found;
  }

  function matchFields(text, topN = 3) {
    const low = text.toLowerCase();
    const skills = extractSkills(text);
    const ranked = [];
    for (const [field, spec] of Object.entries(FIELDS)) {
      const matched = spec.skills.filter(s => skills.has(s));
      const eduHits = spec.edu.filter(e => low.includes(e));
      if (!matched.length && !eduHits.length) continue;
      const fit = Math.min(96, Math.round(matched.length * 100 / 8) + Math.min(10, 5 * eduHits.length));
      ranked.push({ field, fit, matched_skills: matched.slice(0, 12).sort(),
        missing_skills: spec.skills.filter(s => !skills.has(s)).slice(0, 6).sort(),
        blurb: spec.blurb, count: matched.length });
    }
    ranked.sort((a, b) => b.fit - a.fit || b.count - a.count);
    return {
      top_fields: ranked.slice(0, topN),
      radar: { labels: ranked.slice(0, 6).map(r => r.field), values: ranked.slice(0, 6).map(r => r.fit) },
      all_skills: [...skills].sort(), skill_count: skills.size,
    };
  }

  function recommendJobs(text, fields) {
    const skills = extractSkills(text);
    const topFieldNames = fields.map(f => f.field);
    const scored = [];
    for (const job of JOBS) {
      const jobSkills = job.skills.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
      const overlap = jobSkills.filter(s => skills.has(s));
      let score = overlap.length * 3;
      if (topFieldNames.includes(job.field)) score += 6;
      if (score > 0 || topFieldNames.includes(job.field)) {
        scored.push({ title: job.title, company: job.company, location: job.location,
          salary: job.salary, field: job.field, url: "https://in.indeed.com", source: "local",
          match_skills: overlap.slice(0, 6).sort(), score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 12);
  }

  return { matchFields, recommendJobs, extractSkills, FIELDS, JOBS };
})();












/* ============================================================
   5. LENS BOT — exact port of app/services/chatbot.py::_local
   GENERATED by demo/build_bot.py — edit chatbot.py, re-run this.
   Data constants injected from the Python module so answers are
   byte-identical; parity-enforced by tests/engine_parity.py.
   ============================================================ */
ENG.bot = (() => {
  const D = {"FIELD_ROADMAPS": {"Software Engineering": ["DSA in your language of choice + one web framework (Flask/Django or Node)", "two full-stack projects (auth + database + deployed), e.g. a job-tracker app", "flagship project with tests + CI, steady GitHub activity, 150+ DSA problems"], "Data Science & AI": ["Python + NumPy/Pandas + statistics basics, one ML course completed end to end", "two projects: an EDA dashboard + a scikit-learn model with proper validation", "one end-to-end ML project (data→model→demo), a Kaggle entry, results written up like a report"], "Cloud & DevOps": ["Linux + networking basics + one cloud's free tier (AWS or GCP)", "dockerize two of your projects, add CI/CD on GitHub Actions, infra notes in Terraform", "a minikube/k3s cluster demo with a monitoring stack + a public architecture write-up"], "Cybersecurity": ["networking (TCP/IP, HTTP) + Linux + Python scripting", "OWASP Top 10 hands-on: Juice Shop + your first 30 TryHackMe rooms", "home-lab write-ups, CTF scoreboard, a responsible-disclosure style report"], "Product Management": ["product sense: teardowns of 3 apps you love, metrics trees for each", "run one tiny real project: spec → mock → ship → measure with 5 users", "a portfolio of case studies + one metrics-driven improvement story you can narrate"], "UI/UX Design": ["Figma fundamentals + design principles (hierarchy, contrast, spacing)", "redesign two real flows (signup, checkout) with 3-user hallway tests", "case-study portfolio + one small design-system contribution"], "Digital Marketing": ["marketing fundamentals + analytics (GA4) + one channel deep (SEO or short video)", "grow something real for 30 days — a page, newsletter or community — and log numbers", "a case study with funnel metrics and A/B test results"], "Finance & Accounting": ["Excel advanced (pivots, lookups, Power Query) + accounting basics", "two dashboards: a personal finance tracker + public-dataset analysis with SQL", "a financial-modeling case study + one certification module (NCFM/CFA-style)"], "HR & Operations": ["HR fundamentals + labor-law basics + structured-interview design", "run one recruitment drive end-to-end (club/campus), track funnel metrics in a sheet", "a people-analytics mini-project + employer-branding content samples"], "Mechanical & Core Engineering": ["your branch's core subjects + SolidWorks/AutoCAD proficiency + basic GD&T", "two hands-on projects (college club, SAE team, repair/fabrication) with photos and numbers", "an industrial internship report + GATE/PSU prep plan + a documented design portfolio"], "Business & Data Analytics": ["Excel advanced + SQL + one BI tool (Power BI/Tableau) + statistics refresher", "two public-dataset projects: an interactive dashboard + a written insight report", "a business case study with metric trees + a portfolio of 3 dashboards"], "Teaching & EdTech": ["deep subject mastery + pedagogy basics (lesson planning, assessment design)", "teach/tutor real learners weekly; record and review two demo lessons", "a content portfolio (notes/videos) + B.Ed/CTET prep if school teaching is the goal"]}, "ROLE_TO_FIELD": {"data scientist": "Data Science & AI", "data science": "Data Science & AI", "ml engineer": "Data Science & AI", "machine learning engineer": "Data Science & AI", "ai engineer": "Data Science & AI", "devops": "Cloud & DevOps", "artificial intelligence": "Data Science & AI", "cloud engineer": "Cloud & DevOps", "sre": "Cloud & DevOps", "security": "Cybersecurity", "penetration": "Cybersecurity", "cybersecurity": "Cybersecurity", "information security": "Cybersecurity", "cyber security": "Cybersecurity", "ethical hacker": "Cybersecurity", "web developer": "Software Engineering", "web development": "Software Engineering", "frontend": "Software Engineering", "backend": "Software Engineering", "full stack": "Software Engineering", "fullstack": "Software Engineering", "software engineer": "Software Engineering", "software developer": "Software Engineering", "app developer": "Software Engineering", "product manager": "Product Management", "project manager": "Product Management", "business analyst": "Business & Data Analytics", "designer": "UI/UX Design", "ui ux": "UI/UX Design", "ux": "UI/UX Design", "graphic": "UI/UX Design", "digital marketing": "Digital Marketing", "marketing": "Digital Marketing", "seo": "Digital Marketing", "content writer": "Digital Marketing", "social media": "Digital Marketing", "finance": "Finance & Accounting", "accountant": "Finance & Accounting", "analyst": "Business & Data Analytics", "data analyst": "Business & Data Analytics", "hr": "HR & Operations", "recruiter": "HR & Operations", "sales": "Digital Marketing", "business development": "Digital Marketing", "bda": "Digital Marketing", "operations": "HR & Operations", "supply chain": "HR & Operations", "mechanical": "Mechanical & Core Engineering", "civil": "Mechanical & Core Engineering", "electrical": "Mechanical & Core Engineering", "teacher": "Teaching & EdTech", "teaching": "Teaching & EdTech", "professor": "Teaching & EdTech", "nurse": "Healthcare & Life Sciences", "pharma": "Healthcare & Life Sciences", "doctor": "Healthcare & Life Sciences"}, "RESUME_TIPS": "Here are the 5 highest-impact resume fixes:\n\n1. **Quantify everything** — \"Improved API speed by 40%\" beats \"improved API speed\".\n2. **Open bullets with action verbs** — Led, Built, Automated, Optimized.\n3. **Kill the buzzwords** — \"team player\" tells recruiters nothing; outcomes do.\n4. **One column, no tables** — ATS parsers scramble fancy layouts.\n5. **Tailor per job** — mirror the exact skills in the job description.\n\nPaste your resume in the **Resume Studio** and I'll tell you which of these *you* need most.", "INTERVIEW_TIPS": "A framework that works for almost any round:\n\n1. **STAR every story** — Situation, Task, Action, Result — and end with a number.\n2. **Prepare 5 stories** — achievement, failure, conflict, leadership, learning. 80% of questions map to these.\n3. **1-minute self-intro** — present role → core strength → one metric win → why this company.\n4. **Ask them questions** — \"What does success look like in 90 days?\" signals seniority.\n5. **Practice out loud** — you only hear the \"um\"s when you speak.\n\nBetter: open the **🎤 Interview Prep** tab — it generates questions from *your* resume, lets you answer by voice, and scores fillers, confidence and STAR structure.", "FEATURES": "Everything TruthLens AI does, at a glance:\n\n1. **📊 Resume Quality Check** — score /100 across contact, structure, language, impact & ATS, with a fix per issue\n2. **🤖 AI Resume Detector** — how AI-written your text *looks*, with the exact flagged sentences (probability, never a verdict)\n3. **🛠️ Resume Fixer** — auto-repairs issues and exports clean DOCX/PDF\n4. **🔥 Sentence Heatmap + Humanizer** — every sentence colored by AI-look, with honest rewrite suggestions\n5. **🧭 Careers & Jobs** — skill extraction → 12-field fit radar → ranked job listings\n6. **🎯 JD Match** — paste a job post → match score, missing keywords, tailoring plan\n7. **✉️ Cover Letter Generator** — tailored letter from YOUR resume facts + the JD; never invents anything, [brackets] flagged with a fill-checklist\n8. **📄 ATS Templates** — 4 machine-safe layouts (Classic / Technical / Fresher / Compact); content rearranged never invented, every render re-parsed to prove ATS-readability, DOCX + PDF exports\n9. **🎤 Interview Prep** — questions from your resume, answer by voice, scored on fillers & STAR\n10. **🎬 Media Detector** — deepfake/AI-generation signal scan on videos *and photos*\n11. **📑 PDF Report** — the whole analysis as one download\n\nPaste your resume in the **Resume Studio** — then ask me about any result.", "BIGTECH_TIPS": "Getting into Google-class companies:\n\n1. **DSA is the gate** — 150–250 problems (arrays → graphs → DP); LeetCode/Codeforces, most-filtered round\n2. **Projects with depth** — one system you can discuss end-to-end (choices, tradeoffs, scale)\n3. **Fundamentals** — OS, DBMS, networks, OOP: they surface in every product-company loop\n4. **Open source / competitive programming** — visible, verifiable signal outside college brand\n5. **Referrals matter more than brands** — alumni on LinkedIn, a short specific note\n6. **Off-campus season** — hiring challenges, Internshala, career pages\n\nReality check: service companies → product companies is a very common, very doable 2-year route. Ask me a **roadmap for Software Engineering** for the exact 90-day start.", "AFTER_SCHOOL": "Choosing a stream/course after 10th–12th:\n\n**If you like building things with logic** → Computer Science (BTech/BCA) — widest job market, learnable mostly free online\n**Hands-on machines/structures** → Mech/Civil/Electrical core branches — slower start, solid with GATE/PSU options\n**Numbers & business** → B.Com + certifications, or BBA → MBA later\n**Life sciences** → MBBS/BDS/Nursing/Pharma — long but stable\n**Design/creative** → UI/UX (no degree needed — a Figma portfolio) or NID/NIFT\n\nHonest rules: (1) interest × market × daily-grind tolerance beats \"highest package\" lists; (2) college tier matters less than projects + internships by final year; (3) you can pivot — plenty of tech toppers never studied CS.\n\nTell me which subjects you actually enjoy and I'll narrow it down with you.", "EARN_MONEY": "Earning as a student/fresher — the routes that actually pay:\n\n1. **Freelancing a real skill** — video editing, web dev, design, writing: build 3 samples → Fiverr/Upwork/direct DMs. ₹500–5k per gig to start, doubles as portfolio\n2. **Stipend internships** — Internshala \"with stipend\" filter; ₹5–20k/month\n3. **Teach what you know** — tuition, Chegg/Toppr solving, cohort TA (₹10–30k once good)\n4. **Content (slow but compounding)** — YouTube/Instagram in a niche you can sustain 100 uploads in\n5. **Campus gigs** — fest sponsorship, club projects, lab assistant roles\n\nStraight talk: \"passive income with zero skill\" reels are the scam; a boring skill + 90 consistent days is the actual cheat code. Want the ladder? Ask \"roadmap for web development\" or \"for digital marketing\".", "MASTERS_GUIDE": "Masters abroad / MBA — the honest decision frame:\n\n**MS abroad (US/Canada/Germany/UK/Ireland):** strong for depth + global salary bands; cost ₹25L–60L unless funded (TA/RA, scholarships; Germany ~free tuition). Timeline: tests (GRE/IELTS) → SOP + LORs → December deadlines → visa.\n**MBA (India/abroad):** worth it mainly from top-tier programs (IIMs/ISB) — a reset into management; mid-tier rarely pays back.\n**MS vs MBA:** MS if you love the technical craft; MBA for business/leadership tracks, ideally with 2–4 yrs experience.\n**Country shortlist logic:** Germany (cheap, engineering), Canada (PR-friendly), US (biggest market, visa lottery), UK (1-yr masters, costly), Ireland (tech hub, easier stay-back).\n\nDon't start with countries — start with: what job do I want in 5 years, and which route shortens that path?", "GOVT_JOBS": "Government jobs (sarkari) playbook:\n\n1. **Pick ONE lane** — UPSC/state PSC (policy), SSC CGL (ministries), banking (IBPS/SBI PO), railways, defence, PSU via GATE. Splitting prep kills both.\n2. **Previous-year papers are the real syllabus** — solve 10 years' worth, twice\n3. **Current affairs daily** (20–30 min) + one monthly compilation\n4. **Eligibility + age math first** — category, attempts, cutoffs; read the official notification PDF, not YouTube summaries\n5. **Keep a parallel skill** — a years-long prep with no employability backup is the biggest regret story\n\nAnd keep a private-sector resume warm in parallel — a Quality Check here keeps it ready in a day.", "ENGLISH_TIPS": "English & communication — fastest working plan:\n\n1. **Input flood:** podcasts/YouTube at 1.25× on topics you LIKE, 30–45 min daily — subtitles off after week 2\n2. **Speak daily, out loud, alone:** 5 minutes describing your day + record yourself weekly; compare week 1 vs week 4\n3. **Learn chunks, not words:** \"That makes sense\", \"From my experience…\" — connectors > vocabulary\n4. **Shadowing:** repeat 60-second clips of a good speaker line-by-line, matching rhythm\n5. **Interviews:** write answers out, then practice spoken — the 🎤 Interview Prep here scores fillers (\"um\") and pace\n\n30 days of this beats a year of grammar books. Confidence comes from reps, not rules.", "OFFER_FRAMEWORK": "Comparing two job offers — score what actually compounds:\n\n1. **Learning curve** (mentors, modern stack, real users) — ×3 weight; this is your NEXT salary\n2. **Manager & team** (DM future teammates on LinkedIn) — ×3\n3. **Brand for your next jump** — ×2\n4. **Role clarity** — real work vs support bench — ×2\n5. **Total CTC** (ignore joining-bonus glitter) — ×1.5\n6. **Location/remote + hours** — ×1\n\nEarly career → pick learning + manager even at ₹1–2L less; it pays back by jump #2. And negotiate politely before deciding — half of asks get something extra.", "JOKE_LINES": ["Why did the developer go broke? He used up all his cache. 😅 …Okay, back to work — want me to look at your resume?", "Interviewer: 'What's your biggest weakness?' Candidate: 'Honesty.' Interviewer: 'I don't think honesty is a weakness.' Candidate: 'I don't care what you think.' 😄 Now — shall we prep *your* answers?", "My resume's greatest skill? 'Works well under pressure' — written at 3 AM before the deadline. 😅 Want a real score? Paste it in the Studio."], "FALLBACK_STOPWORDS": ["about", "actually", "after", "also", "are", "because", "been", "before", "being", "between", "could", "does", "done", "from", "have", "into", "just", "know", "like", "need", "only", "please", "really", "shall", "should", "tell", "than", "that", "their", "them", "then", "there", "they", "this", "want", "what", "when", "where", "which", "will", "with", "would", "you", "your"]};
  const FIELD_ROADMAPS = D.FIELD_ROADMAPS;
  const ROLE_TO_FIELD = D.ROLE_TO_FIELD;
  const RESUME_TIPS = D.RESUME_TIPS, INTERVIEW_TIPS = D.INTERVIEW_TIPS, FEATURES = D.FEATURES;
  const BIGTECH_TIPS = D.BIGTECH_TIPS, AFTER_SCHOOL = D.AFTER_SCHOOL, EARN_MONEY = D.EARN_MONEY;
  const MASTERS_GUIDE = D.MASTERS_GUIDE, GOVT_JOBS = D.GOVT_JOBS, ENGLISH_TIPS = D.ENGLISH_TIPS;
  const OFFER_FRAMEWORK = D.OFFER_FRAMEWORK, JOKE_LINES = D.JOKE_LINES;
  const FALLBACK_STOPWORDS = new Set(D.FALLBACK_STOPWORDS);
  const EMOJI_EDGE = /^[\s!?.,\u{1F300}-\u{1FAFF}\u2600-\u27BF]+|[\s!?.,\u{1F300}-\u{1FAFF}\u2600-\u27BF]+$/gu;

  function has(text, ...phrases) {
    for (const p of phrases)
      if (new RegExp("(?<![a-z])" + escReg(p) + "(?![a-z])").test(text)) return true;
    return false;
  }
  function fieldFor(text) {
    for (const [role, field] of Object.entries(ROLE_TO_FIELD))
      if (has(text, role)) return field;
    return null;
  }
  const skillsIn = text => [...ENG.careers.extractSkills(text)].sort().slice(0, 6);
  const fieldsForSkill = sk => Object.entries(ENG.careers.FIELDS)
    .filter(([, spec]) => spec.skills.includes(sk)).map(([f]) => f).slice(0, 2);
  const title1 = s => s.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

  function roadmap(field) {
    const r = FIELD_ROADMAPS[field] || ["one structured course on the fundamentals",
      "two small real projects", "one flagship project + tailored applications"];
    return "A 90-day roadmap for **" + field + "**:\n\n"
      + "**Days 1\u201330 \u2014 Fundamentals**\n" + r[0] + "\n\n"
      + "**Days 31\u201360 \u2014 Build**\n" + r[1] + "\n\n"
      + "**Days 61\u201390 \u2014 Proof & outreach**\n" + r[2] + "\n"
      + "+ apply to 10 tailored roles/week and re-check your Resume Score after each phase \u{1F4C8}";
  }

  const TOPIC_SKIP = new Set(("my the a an new tech it this that good best right any some what which your our their "
    + "about for into towards toward like love with in on as at of to is are do does how why be "
    + "stuff things line path field job jobs work scope future me you").split(" "));

  function roleCard(field) {
    return "**" + field + "** \u2014 solid choice if it matches your profile:\n\n"
      + "\u2022 **Demand**: steady hiring across product and services companies\n"
      + "\u2022 **Entry proof that works**: 2\u20133 real projects + internships, not certificate stacks\n"
      + "\u2022 **Fastest route**: ask me \"roadmap for " + field + "\" \u2014 I'll lay out 90 days step by step.\n\n"
      + "Run \u{1F9ED} Careers with your resume to see how close you already are.";
  }

  function unknownFieldReply(topic) {
    return "**" + title1(topic) + "** \u2014 honest answer: I track 12 tech-adjacent career fields, and " + topic + " isn't one of them, "
      + "so I won't pretend to rank its job market.\n\n"
      + "But the *method* is universal: (1) list your transferable skills, (2) find where they meet market demand, "
      + "(3) build 90 days of proof.\n\nIf you're weighing tech-adjacent paths, paste your resume \u2192 "
      + "\u{1F9ED} Careers ranks all 12 fields by fit.";
  }

  function fallback(message) {
    const m = message.trim();
    const words = (m.toLowerCase().match(/[A-Za-z][A-Za-z'\-]*/g)) || [];
    const topic = [...words].reverse().find(w => w.length > 4 && !FALLBACK_STOPWORDS.has(w))
      || [...words].reverse().find(w => w.length > 4) || "that";
    const T = topic.charAt(0).toUpperCase() + topic.slice(1);
    const variants = [
      "**" + T + "** \u2014 I don't want to guess at that one: my brain runs locally and is career-only, "
      + "so a made-up answer would be worse than none.\n\nWhat I *can* nail for you:\n"
      + "\u2022 **Resume** \u2014 paste it in the Studio \u2192 score + exact fixes\n"
      + "\u2022 **Career direction** \u2014 \"roadmap for data science\", \"which field fits me?\"\n"
      + "\u2022 **Interviews & salary** \u2014 frameworks that actually work",
      "Honest scope-check: **" + topic + "** isn't something I track \u2014 I'm Lens, a career copilot, not a general chatbot.\n\n"
      + "If there's a career angle to your question (skill, job, degree choice, interview), re-ask it that way and "
      + "I'll give you a detailed answer. Otherwise the **chat widget's quick-chips** below show my sharpest topics.",
      "That's a bit outside my lane \u2014 I specialise in resumes, careers, interviews and the tools on this site.\n\n"
      + "If **" + topic + "** relates to your studies or job hunt, add one line of context (your field/level/goal) and "
      + "I'll do my best.\n\nMeanwhile, try: \"score my resume\", \"roadmap for web development\", or \"interview tips\".",
      "I'd rather admit limits than bluff: I run 100% locally, so **" + topic + "** is beyond my knowledge.\n\n"
      + "My home turf:\n1. Resume scoring, AI-text detection, one-click fixing\n"
      + "2. 12 career fields + 90-day roadmaps\n3. Interview prep with voice answers\n"
      + "4. Salary, offers, fresher strategy\n\nPick one \u2014 or paste your resume and I'll take it from there.",
    ];
    let h = 0;
    for (const ch of m) h += ch.codePointAt(0);
    return variants[h % variants.length];
  }

  function reply(message, ctx = {}) {
    const m = (message || "").toLowerCase().trim();
    if (!m) return "Ask me anything about your resume, career direction, interviews or how the tools work.";

    // 1. pure farewell / thanks / greeting
    const core = m.replace(EMOJI_EDGE, "");
    if (has(core, "bye", "goodbye", "see you", "good night", "tata"))
      return "Good luck out there! \u{1F680} One last tip: quantify your bullets \u2014 numbers get interviews. Ping me anytime.";
    if (has(core, "thanks", "thank you", "thank", "thx", "shukriya") && core.length < 30)
      return "Anytime! \u{1F64C} Re-check your resume whenever you add a project \u2014 the Dashboard charts your score over time; it's genuinely satisfying to watch it climb.";
    if (/^(hello|hii?|hey+|namaste|yo|hola|good (morning|afternoon|evening|day))( there| team| everyone| guys| all)?[ .!\u{1F300}-\u{1FAFF}\u2600-\u27BF]*$/u.test(core)) {
      const name = ctx.name ? " " + String(ctx.name).split(/\s+/)[0] : "";
      return "Hey" + name + "! \u{1F44B} I'm **Lens**, your career copilot \u2014 I know your scores, all 7 tools here, "
        + "resume strategy, career fields and interview prep.\n\nWhat's on your mind?";
    }

    // 2. identity
    if (has(m, "your name", "who are you", "what are you") && m.length < 40)
      return "I'm **Lens** \u{1F916} \u2014 the built-in career copilot of TruthLens AI. I run locally for career & "
        + "platform questions, and I upgrade automatically to Claude when the server has an API key. "
        + "What can I do for you?";

    // 3. score questions (ctx-aware)
    if ((has(m, "score", "marks", "grade", "rating") && has(m, "my", "resume", "cv", "check"))
        || has(m, "my score", "check my resume", "rate my resume", "resume score")
        || (has(m, "resume", "cv") && has(m, "good", "okay", "fine", "bad", "review", "improve my"))) {
      // use their stated number if they gave one ("I got 42 — what does that mean?")
      const stated = m.match(/(?<![\d.])(100|[1-9]?\d)\s*(?:\/\s*100|%|marks?|score|points?)?(?![\d.])/);
      let s = (ctx.last_score != null) ? ctx.last_score : (stated ? parseInt(stated[1], 10) : null);
      if (s != null) {
        const verdict = s >= 85 ? "excellent \u2014 fine-tune with quantified bullets and you're done."
          : s >= 70 ? "solid. Push past 85 by clearing the high-severity issues first \u2014 they're labeled in the report."
          : "below the shortlist bar. Run the Fixer, then add one metric per bullet \u2014 those two moves alone usually add 10\u201315 points.";
        return "Your latest Resume Score is **" + s + "/100** \u2014 " + verdict + "\n\n"
          + "Want the exact issues? They're in the Studio's Quality panel \u2014 or ask me \"what makes a resume score high?\" for the recipe.";
      }
      return "You don't have a score yet \u2014 paste your resume in the **Resume Studio** \u2192 **Quality Check** "
        + "(takes ~3 seconds). 85+ is shortlist territory.\n\n" + RESUME_TIPS;
    }

    // 4. rewrite / translate requests (the case that broke the old bot)
    if (has(m, "translate", "correct this", "fix this", "rephrase", "paraphrase", "grammar",
            "natural english", "rewrite this", "improve this sentence", "make it correct"))
      return "If that text is **resume content** \u2014 paste it into the Studio: the **Fixer** rewrites weak lines "
        + "professionally (\"responsible for\u2026\" \u2192 \"Led\u2026\") with a before\u2192after preview.\n\n"
        + "If it's **interview phrasing** \u2014 the \u{1F3A4} Interview Prep scores your spoken answer and shows a model answer.\n\n"
        + "Honest note: I'm a career copilot, not a translation engine \u2014 but tell me the *goal* of the sentence "
        + "(email to HR? summary line? answer draft?) and I'll draft it with you.";

    // 5. AI detector
    if (has(m, "ai detector", "ai score", "ai probability", "ai-generated", "ai generated", "chatgpt",
            "is my text ai", "detect ai", "ai writing", "humanize", "plagiarism",
            "ai written", "written by ai", "ai likha", "ai content", "ai text", "ai check")
       && !has(m, "photo", "image", "picture", "selfie", "pic", "video"))
      return "The **AI Detector** estimates how AI-written text *looks*: burstiness (sentence-length rhythm), "
        + "vocabulary variety, formal-connector density and a bank of stock LLM phrases \u2014 then shows the exact "
        + "sentences it flagged and why.\n\nTwo honest notes: it's a **probability, never proof**; and to sound "
        + "more *you* \u2014 vary sentence lengths, delete stock phrases (\"delve\", \"results-driven\"), and add "
        + "specifics only you could know. Run it in the Studio's \u{1F916} panel.";

    // 6. video / deepfake
    if (has(m, "video", "deepfake", "deep fake", "manipulated",
            "photo", "image", "picture", "selfie"))
      return "The **\u{1F3AC} Media Lab** scans **videos** (frame texture uniformity, face stability, temporal jumps \u2192 "
        + "per-frame timeline) and now **photos** too (detail evenness + sensor-noise floor \u2192 AI-generation "
        + "probability). Honest limit: signal heuristics, not a trained model \u2014 a probability with reasoning, never proof.\n\n"
        + "Upload tips: videos \u2014 **MP4 (H.264) under 256 MB** (phone HEVC .mov usually needs converting); "
        + "photos \u2014 JPG/PNG/WEBP straight in.";

    // 7. interview
    if (has(m, "interview", "hr round", "technical round", "tell me about yourself", "behavioural", "behavioral"))
      return INTERVIEW_TIPS;

    // 8. JD matching
    if (has(m, "job description", "jd match", "match score", "tailor", "ats keywords", "job post",
            "keyword match", "tailoring"))
      return "Use **\u{1F3AF} Match a Job** in the Studio: paste the job post \u2192 ATS match score /100, the exact required "
        + "skills you're missing, keyword gaps, and a tailoring plan (what to strengthen vs what to add only "
        + "if true).\n\nGolden rule: mirror the posting's *exact* keywords in bullets where you have real proof \u2014 "
        + "never claim skills you can't defend in the interview.";

    // 9. ATS / format
    if (has(m, "ats", "template", "layout", "photo", "columns") && has(m, "resume", "cv", "ats"))
      return "ATS-safe formatting rules:\n\n"
        + "1. **One column** \u2014 no tables, text boxes or columns\n"
        + "2. **Standard headings** \u2014 Experience, Education, Skills (parsers look for these)\n"
        + "3. **No photo/graphics** for corporate roles\n"
        + "4. **Real text, not images of text** \u2014 DOCX or text-based PDF\n"
        + "5. **Keywords from the job post** in bullets \u2014 \u{1F3AF} JD Match verifies they're all there.\n\n"
        + "The Quality Checker's ATS category scores all of this automatically.";

    // 10. salary
    if (has(m, "salary", "package", "ctc", "negotiate", "pay scale", "stipend", "maangna"))
      return "Salary strategy that actually works:\n\n"
        + "1. **Never say a number first** \u2014 ask the budgeted range for the role\n"
        + "2. **Anchor with market data** \u2014 AmbitionBox/Glassdoor for your city + stack\n"
        + "3. **Negotiate the whole package** \u2014 base, bonus, learning budget, WFH days, joining bonus\n"
        + "4. **Competing offers are the biggest lever** \u2014 run processes in parallel\n"
        + "5. Stay warm \u2014 it's a partnership, not a battle.\n\n"
        + "Freshers in India: know your tier's typical band and aim at the top of it, not above it.";

    // 10a. "my name is X" — acknowledge by name
    const nm = (message || "").match(/\b(?:my name is|this is|call me)\s+([A-Za-z]{2,20})\b/i);
    if (nm && m.length < 60) {
      const who = nm[1].charAt(0).toUpperCase() + nm[1].slice(1);
      return "Nice to meet you, **" + who + "**! \u{1F64C} I'm Lens \u2014 I can score your resume, show which of 12 career "
        + "fields fits you, match a job post, or drill you for interviews.\n\nWhere shall we start, " + who + "?";
    }

    // 10b. big tech / dream companies
    if (has(m, "google", "faang", "maang", "microsoft", "netflix", "big tech", "product based",
            "product-based", "faang company") || (has(m, "amazon", "meta") && has(m, "job", "career", "company", "hire")))
      return BIGTECH_TIPS;

    // 10c. after school / stream & course picking
    if (has(m, "after 12th", "after 10th", "12th ke baad", "10th ke baad", "which stream",
            "which course", "best course", "after graduation", "btech or", "b.tech or",
            "science or commerce", "which degree", "best degree"))
      return AFTER_SCHOOL;

    // 10d. earn money / freelancing / side income
    if (has(m, "earn money", "make money", "earn online", "paisa", "side income", "side hustle",
            "passive income", "freelance", "freelancing", "earn as a student"))
      return EARN_MONEY;

    // 10e. masters / MBA / study abroad
    if (has(m, "masters", "study abroad", "mba", "gre", "gmat", "ielts", "toefl",
            "best country", "which country", "ms in", "ms abroad", "scholarship"))
      return MASTERS_GUIDE;

    // 10f. government jobs
    if (has(m, "government job", "sarkari", "upsc", "ssc", "bank exam", "civil service",
            "railway exam", "psu"))
      return GOVT_JOBS;

    // 10g. english / communication
    if (has(m, "improve english", "english speaking", "communication skill", "communication skills",
            "soft skill", "soft skills", "speak english", "stage fear", "public speaking"))
      return ENGLISH_TIPS;

    // 10h. comparing offers
    if (has(m, "two offers", "two job offers", "which offer", "compare offers", "offer letter",
            "multiple offers"))
      return OFFER_FRAMEWORK;

    // 10i. joke
    if (has(m, "joke", "make me laugh", "something funny", "bored")) {
      let h = 0;
      for (const ch of m) h += ch.codePointAt(0);
      return JOKE_LINES[h % JOKE_LINES.length];
    }

    // 11. career direction (ctx-aware)
    if (has(m, "which field", "career", "confused", "switch", "what should i do", "future",
            "right for me", "best field", "scope")) {
      const skills = skillsIn(m);
      if (skills.length && !has(m, "my resume")) {
        const sk = skills[0];
        const fields = fieldsForSkill(sk);
        const extra = skills.length > 1 ? " Also detected: " + skills.slice(1, 3).join(", ") + "." : "";
        return "**" + title1(sk) + "** is genuinely valuable \u2014 it powers **"
          + (fields.length ? fields.join(" and ") : "several fields") + "**." + extra + "\n\n"
          + "To make it count on a resume: (1) one guided course \u2192 (2) a real project using " + sk + " with a number "
          + "in the outcome \u2192 (3) list it with proof: \"Cut report time 60% using " + sk + "\".\n\n"
          + "Want the plan? Ask \"roadmap for " + (fields[0] || sk) + "\".";
      }
      const fieldHere = fieldFor(m);
      if (fieldHere) return roleCard(fieldHere);
      // honest echo when they ask about a field I don't track ("what about gardening career?")
      const cidx = m.indexOf("career");
      if (cidx > 0) {
        const toks = (m.slice(0, cidx).match(/[a-z][a-z\-]{2,20}/g) || []).filter(w => !TOPIC_SKIP.has(w));
        const topic = toks.length ? toks[toks.length - 1] : null;
        if (topic && !fieldFor(topic) && !skillsIn(topic).length
            && !(toks.length > 1 && fieldFor(toks.slice(-2).join(" "))))
          return unknownFieldReply(topic);
      }
      if (ctx.top_field)
        return "From your resume, your strongest fit is **" + ctx.top_field + "**.\n\n"
          + "My honest advice: pick the field where (a) your existing skills overlap most, (b) you can show a "
          + "portfolio in 90 days, (c) the work itself doesn't bore you.\n\n"
          + "Ask me for a **roadmap for " + ctx.top_field + "** and I'll lay out the 90 days step by step \u2014 "
          + "or run **\u{1F9ED} Careers** for the full 12-field radar and job matches.";
      return "Let's find your direction \u2014 paste your resume and run **\u{1F9ED} Careers**: I'll extract your skills, "
        + "rank 12 fields by fit and list matching jobs.\n\nRule of thumb: best field = skills you already have \u00d7 "
        + "market demand \u00d7 work you can do daily without hating it. Tell me your background (degree + what "
        + "you've built) and I'll reason it with you.";
    }

    // 12. roadmap / learning plans
    if (has(m, "roadmap", "study plan", "how to learn", "where to start", "90 day", "learning path",
            "syllabus", "how do i start", "how to become")) {
      const field = fieldFor(m) || ctx.top_field;
      if (field) return roadmap(field);
      return "Tell me the field and I'll give you the exact 90-day plan \u2014 e.g. \"roadmap for data science\", "
        + "\"how to become a web developer\", \"learn devops\".\n\nOr run \u{1F9ED} Careers first so the plan follows "
        + "*your* skill profile.";
    }

    // 13. role questions
    const roleField = fieldFor(m);
    if (roleField) return roleCard(roleField);

    // 14. bare skills question
    const skIn = skillsIn(m);
    if (skIn.length && has(m, "good", "scope", "learn", "useful", "demand", "which", "what", "jobs",
                           "future", "skill", "course", "worth", "kaisa", "kare", "kaise")) {
      const sk = skIn[0];
      const fields = fieldsForSkill(sk);
      return "**" + title1(sk) + "** \u2014 yes, worth it: it powers **"
        + (fields.length ? fields.join(" and ") : "several fields") + "**.\n\n"
        + "Ladder that actually lands jobs: course \u2192 project with a metric using " + sk + " \u2192 resume bullet with proof "
        + "(\"Automated X with " + sk + ", saving Y hrs\"). Ask \"roadmap for " + (fields[0] || sk) + "\" for the 90-day plan.";
    }

    // 15. fresher / no experience
    if (has(m, "fresher", "no experience", "first job", "intern", "internship", "college student",
            "final year", "pass out"))
      return "Fresher playbook:\n\n"
        + "1. **Projects > certificates** \u2014 two demo-able projects beat ten course badges\n"
        + "2. **Internships**: apply to 5/week on Internshala/LinkedIn; even short ones count\n"
        + "3. **Resume**: one page, project-first layout, GitHub link with real commits\n"
        + "4. **Referrals**: message 3 alumni/week with a genuine note, not \"refer me\"\n"
        + "5. **Aptitude + basic DSA** \u2014 most mass recruiters filter on these first.\n\n"
        + "Paste your resume in the Studio \u2014 I'll score it and show what recruiters will flag.";

    // 16. job applications
    if (has(m, "job", "jobs", "vacancy", "vacancies", "opening", "hiring", "apply", "application",
            "placement", "off campus", "offcampus", "linkedin", "naukri"))
      return "Applying smart beats applying hard:\n\n"
        + "1. **10 tailored applications/week** beats 100 spray-and-pray clicks\n"
        + "2. Mirror each posting's keywords first \u2014 **\u{1F3AF} Match a Job** verifies coverage\n"
        + "3. Run **\u{1F9ED} Careers & Jobs** after pasting your resume \u2014 listings ranked by skill overlap\n"
        + "4. Track everything in a sheet (company, date, status, follow-up)\n"
        + "5. **Referrals double your callback rate** \u2014 ask politely.\n\n"
        + "Naukri, LinkedIn, Wellfound (startups) and direct career pages beat random portals.";

    // 17. platform help (generic — AFTER specific intents)
    if (has(m, "what can you do", "features", "how does this work", "how to use", "guide",
            "help me", "how it works", "what is this", "about this website", "about truthlens", "help",
            "kya hai", "kya hota hai", "kaise use kare"))
      return FEATURES;

    // 18. small talk
    if (has(m, "how are you", "how r u", "how's it going", "what's up") && m.length < 30)
      return "Doing great \u2014 I've been reading resumes all day \u{1F604}. How can I help yours? Score a resume, match a job post, or practice interview answers?";

    // 19. long pasted content with no question
    if (m.split(/\s+/).length > 25 && !has(m, "who", "what", "how", "why", "when", "which", "is", "are",
                                           "can", "should", "kya", "kaise"))
      return "That looks like content to analyze rather than a question \u{1F642}\n\n"
        + "\u2022 **Resume?** \u2192 paste it in the Studio (or open the .pdf/.docx) \u2192 Quality Check\n"
        + "\u2022 **Job post?** \u2192 \u{1F3AF} Match a Job\n"
        + "\u2022 **Something else** \u2192 ask it as a question (\"how do I\u2026\", \"which is better\u2026\") and I'll give a real answer.";

    return fallback(message);
  }

  return { reply };
})();

/* ============================================================
   6. IN-BROWSER VIDEO ANALYZER
   Real frame sampling via <video> + canvas: Laplacian variance
   uniformity + temporal discontinuities (face model needs server).
   ============================================================ */
ENG.video = (() => {
  async function analyze(file, onProgress) {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.src = url;
    await new Promise((res, rej) => {
      video.onloadedmetadata = res;
      video.onerror = () => rej(new Error("Could not decode the video file."));
      setTimeout(() => rej(new Error("Video took too long to load.")), 15000);
    });
    const duration = video.duration;
    if (!isFinite(duration) || duration < 0.5) { URL.revokeObjectURL(url); throw new Error("Video too short to analyze."); }

    const N = Math.min(16, Math.max(8, Math.floor(duration * 2)));
    const W = 160, H = 120;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const laps = [], diffs = [], timeline = [];
    let prev = null;
    for (let i = 0; i < N; i++) {
      const t = (duration - 0.1) * i / (N - 1);
      await seek(video, t);
      ctx.drawImage(video, 0, 0, W, H);
      const img = ctx.getImageData(0, 0, W, H).data;
      const gray = new Float32Array(W * H);
      for (let p = 0; p < W * H; p++)
        gray[p] = 0.299 * img[p * 4] + 0.587 * img[p * 4 + 1] + 0.114 * img[p * 4 + 2];
      laps.push(laplacianVar(gray, W, H));
      if (prev) {
        let d = 0;
        for (let p = 0; p < gray.length; p++) d += Math.abs(gray[p] - prev[p]);
        diffs.push(d / gray.length);
      }
      prev = gray;
      timeline.push(t);
      onProgress && onProgress(0.15 + 0.75 * i / (N - 1), `Sampling frame ${i + 1}/${N}…`);
    }
    URL.revokeObjectURL(url);
    onProgress && onProgress(0.95, "Fusing signals…");

    const lapMean = mean(laps), lapStd = pstdev(laps);
    const uniformity = lapMean ? 1 - Math.min(1, (lapStd / lapMean) / 0.9) : 0;
    const dMean = mean(diffs), dStd = pstdev(diffs);
    const jumps = diffs.filter(d => d > dMean + 2.5 * dStd).length;
    const jumpRatio = diffs.length ? jumps / diffs.length : 0;

    // Gate (parity with server): uniformity only counts as a synthetic tell at
    // LOW texture levels; consistently sharp/grainy footage caps at 0.35.
    const sharpNoise = lapMean > 800;
    const sUniform = sharpNoise ? Math.min(uniformity, 0.35) : uniformity;
    const sJump = clamp01(jumpRatio * 6);
    const probability = Math.round((0.66 * sUniform + 0.34 * sJump) * 1000) / 10;

    const signals = [
      { name: "Detail uniformity", score: Math.round(sUniform * 100),
        value: `Laplacian-variance spread ${lapStd.toFixed(1)} around mean ${lapMean.toFixed(1)}`,
        detail: sharpNoise
          ? "Consistently sharp, grainy frames — typical of real low-light or compressed camera footage, not a synthetic tell."
          : sUniform > 0.55 ? "Frame sharpness is suspiciously uniform — generative video often has an unnaturally even texture level." : "Detail levels fluctuate the way natural camera footage does." },
      { name: "Temporal discontinuities", score: Math.round(sJump * 100),
        value: `${Math.round(jumpRatio * 100)}% of sampled gaps are abrupt`,
        detail: sJump > 0.3 ? "Sudden content jumps that don't look like cuts — diffusion models sometimes produce these at segment boundaries." : "No unexplained temporal spikes detected." },
      { name: "Face stability", score: 0, value: "skipped",
        detail: "Face-cascade model runs on the Flask server (python run.py) — skipped in this browser demo and excluded from the score." },
      { name: "Face geometry drift", score: 0, value: "skipped",
        detail: "Face-cascade model runs on the Flask server — skipped in this browser demo and excluded from the score." },
    ];

    const lo = Math.min(...laps), hi = Math.max(...laps);
    const tl = timeline.map((t, i) => ({ t: +t.toFixed(2), score: +(40 * (1 - (laps[i] - lo) / Math.max(hi - lo, 1e-6)) + 20 * uniformity).toFixed(1) }));

    let band, tone;
    if (probability >= 65) { band = "High likelihood of AI generation / manipulation"; tone = "danger"; }
    else if (probability >= 40) { band = "Some synthetic-media signals present"; tone = "warn"; }
    else { band = "Few synthetic signals — looks consistent with real capture"; tone = "good"; }

    return { ok: true, ai_probability: probability, band, tone,
      confidence: "low-to-medium (browser signal heuristics)",
      stats: { frames_sampled: N, duration_s: +duration.toFixed(1), fps: "—", faces_detected_pct: 0 },
      signals, timeline: tl,
      disclaimer: "Browser-mode heuristic analysis (2 of 4 server signals). State-of-the-art generators can pass these checks and compressed real video can trip them. One signal among many — never proof." };
  }

  function seek(video, t) {
    return new Promise((res, rej) => {
      const done = () => { video.removeEventListener("seeked", done); res(); };
      video.addEventListener("seeked", done);
      video.currentTime = t;
      setTimeout(() => { video.removeEventListener("seeked", done); res(); }, 4000);
    });
  }

  function laplacianVar(gray, W, H, x0, y0, x1, y1) {
    x0 = Math.max(x0 || 1, 1); y0 = Math.max(y0 || 1, 1);
    x1 = Math.min(x1 || W - 1, W - 1); y1 = Math.min(y1 || H - 1, H - 1);
    let sum = 0, sumSq = 0, count = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * W;
      for (let x = x0; x < x1; x++) {
        const i = row + x;
        const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - W] - gray[i + W];
        sum += lap; sumSq += lap * lap; count++;
      }
    }
    const m = sum / Math.max(count, 1);
    return sumSq / Math.max(count, 1) - m * m;
  }

  /* ---------- single-image signal scan (parity intent with the server's
     _analyze_image: tile detail evenness + noise floor; browser approximation) */
  async function analyzeImage(file, onProgress) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error("Could not decode the image — it may be corrupt, or actually a video with an image extension."));
      setTimeout(() => rej(new Error("Image took too long to load.")), 15000);
      img.src = url;
    });
    onProgress && onProgress(0.25, "Decoding pixels…");
    const scale = Math.min(1, 640 / Math.max(img.width || 640, img.height || 640));
    const W = Math.max(32, Math.round((img.width || 640) * scale));
    const H = Math.max(32, Math.round((img.height || 640) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) { URL.revokeObjectURL(url); throw new Error("Canvas is unavailable in this browser."); }
    ctx.drawImage(img, 0, 0, W, H);
    const data = ctx.getImageData(0, 0, W, H).data;
    URL.revokeObjectURL(url);
    const gray = new Float32Array(W * H);
    for (let p = 0; p < W * H; p++)
      gray[p] = 0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2];
    onProgress && onProgress(0.55, "Scanning detail evenness…");

    // signal 1: 4x4 tile sharpness evenness
    const tiles = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x0 = Math.floor(c * W / 4), x1 = Math.floor((c + 1) * W / 4);
      const y0 = Math.floor(r * H / 4), y1 = Math.floor((r + 1) * H / 4);
      tiles.push(laplacianVar(gray, W, H, x0, y0, x1, y1));
    }
    const lapMean = mean(tiles), lapStd = pstdev(tiles);
    const cvRatio = lapMean ? lapStd / lapMean : 0;
    const uniformity = Math.max(0, 1 - Math.min(1, cvRatio / 1.1));
    const sharpNoise = lapMean > 1200;
    const sUniform = sharpNoise ? Math.min(uniformity, 0.35) : uniformity;
    onProgress && onProgress(0.8, "Measuring noise floor…");

    // signal 2: sensor-noise floor (diff vs 3x3 box blur)
    let nsum = 0, ncount = 0;
    for (let y = 1; y < H - 1; y++) {
      const row = y * W;
      for (let x = 1; x < W - 1; x++) {
        const i = row + x;
        const avg = (gray[i - 1] + gray[i + 1] + gray[i - W] + gray[i + W] + gray[i]) / 5;
        nsum += Math.abs(gray[i] - avg); ncount++;
      }
    }
    const noise = ncount ? nsum / ncount : 0;
    const sSmooth = noise < 1.1 ? 0.75 : noise < 2.0 ? 0.45 : noise < 3.0 ? 0.15 : 0.05;
    onProgress && onProgress(0.95, "Fusing signals…");

    const probability = Math.round((0.6 * sUniform + 0.4 * sSmooth) * 1000) / 10;
    const signals = [
      { name: "Detail evenness", score: Math.round(sUniform * 100),
        value: `tile sharpness cv=${cvRatio.toFixed(2)} across ${tiles.length} tiles`,
        detail: sharpNoise ? "Consistently sharp/grainy throughout — typical of a real high-ISO or compressed photo, not a synthetic tell."
          : sUniform > 0.55 ? "Detail level is unusually even everywhere — generative images often keep one uniform texture across the whole frame."
          : "Detail varies across the image the way real camera shots do." },
      { name: "Noise floor", score: Math.round(sSmooth * 100),
        value: `residual noise level ${noise.toFixed(1)}`,
        detail: sSmooth > 0.5 ? "Very low fine-grain noise — over-smooth surfaces are common in generated images (note: heavy re-saving/beauty filters can do this too)."
          : "A natural level of sensor-style grain is present." },
      { name: "Face context", score: 0, value: "not available in browser",
        detail: "Face checks run on the Flask server (python run.py). By eye: eyes, teeth, earrings and background lines remain the most reliable deepfake tells." },
    ];

    let band, tone;
    if (probability >= 65) { band = "High likelihood of AI generation"; tone = "danger"; }
    else if (probability >= 40) { band = "Some synthetic-image signals present"; tone = "warn"; }
    else { band = "Few synthetic signals — looks consistent with a real photo"; tone = "good"; }

    return { ok: true, media: "image", ai_probability: probability, band, tone,
      confidence: "low (single-image heuristics — weaker than video signals)",
      stats: { frames_sampled: 1, width: W, height: H, faces_detected_pct: 0 },
      signals, timeline: [{ t: 0, score: probability }],
      disclaimer: "Single-image heuristics are weak evidence: modern generators pass them easily and beauty filters/recompression trip them. Never treat this as proof — cross-check with reverse image search." };
  }

  return { analyze, analyzeImage };
})();

/* Node export (for the parity test) */

/* ============================================================
   7. INTERVIEW PREP  — exact port of app/services/interview.py
   ============================================================ */
ENG.interview = (() => {
  const BEHAVIORAL = [
    { q: "Tell me about yourself.",
      tip: "60–90 seconds: present role → key strength → 1 achievement with a number → why this role.",
      model: "I'm a {role} with hands-on experience in {skill1} and {skill2}. In my last project, I {achievement}. I'm now looking to bring that to a team like yours where {why}." },
    { q: "What is your greatest strength, and how has it helped you at work?",
      tip: "One strength + one concrete story with a measurable outcome.",
      model: "My greatest strength is turning messy requirements into working systems. For example, with {skill1} I {achievement}, which helped my team ship on time." },
    { q: "Describe a challenging problem you solved. What was your approach?",
      tip: "STAR: Situation → Task → Action → Result. Spend most time on Action.",
      model: "While working with {skill1}, I hit {challenge}. I broke it down, tested options, and chose {approach} — the result was {result}." },
    { q: "Tell me about a time you failed. What did you learn?",
      tip: "Pick a real failure, own it, end on the lesson applied later.",
      model: "Early on, I underestimated {challenge} and missed a deadline. I owned it, communicated early the next time, and I've used {approach} ever since to stay ahead of risk." },
    { q: "Why should we hire you over other candidates?",
      tip: "Match 2–3 of your strongest proof points to their exact needs.",
      model: "You need someone strong in {skill1} and {skill2} who can deliver independently — that's exactly what I did when I {achievement} with a measurable result." },
    { q: "Where do you see yourself in 3–5 years?",
      tip: "Show ambition tied to growing *within* their company.",
      model: "I want to deepen my expertise in {skill1}, take ownership of larger systems, and grow toward mentoring a small team — ideally right here as the team scales." },
  ];
  const SITUATIONAL = [
    { q: "How do you handle tight deadlines and pressure?",
      tip: "Give a real framework: prioritise, communicate early, cut scope not quality.",
      model: "I prioritise by impact, communicate risks early, and cut scope — never quality. Under a recent deadline I {achievement} by focusing on the critical path first." },
    { q: "How would you handle disagreement with a teammate or manager?",
      tip: "Show you disagree with data and respect, not ego.",
      model: "I'd first make sure I truly understand their view, then present my case with data. On a past project this turned a disagreement about {skill1} into a better combined solution." },
    { q: "Why do you want to work at our company specifically?",
      tip: "Research answer: product, mission, tech stack — not \"it's a big company\".",
      model: "Your work in this domain and the tech stack ({skill1}-centric) match exactly where I do my best work, and the growth path fits where I'm heading." },
    { q: "Do you have any questions for us?",
      tip: "Always say yes — ask about the team's biggest current challenge.",
      model: "Yes — what does success look like in the first 90 days for this role, and what's the hardest problem the team is working on right now?" },
  ];
  const FIELD_QUESTIONS = {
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
  };
  const GENERIC_TECHNICAL = [
    "You mention {skill} on your resume — walk me through something real you built with it.",
    "What's the hardest technical concept you've had to learn on the job?",
    "How do you keep your {skill} skills current?",
    "Describe a project you're most proud of — what was YOUR specific contribution?",
    "If you had to teach {skill} to a junior in 15 minutes, how would you structure it?",
    "Walk me through your process from getting a task to delivering it.",
    "Tell me about a deal/project you almost lost and how you recovered it.",
    "A class/team/client that pushed back on your work — how did you respond?",
  ];

  const FILLERS = ["um", "umm", "uh", "uhh", "erm", "hmm", "like", "you know", "basically",
    "actually", "literally", "kind of", "sort of", "you see", "i mean", "stuff like that"];
  const HEDGES = ["i think", "maybe", "probably", "i guess", "not sure", "kind of",
    "sort of", "i feel like", "just a", "only a", "trying", "hopefully"];
  const POWER = ["led", "built", "created", "designed", "achieved", "improved", "reduced",
    "increased", "delivered", "launched", "solved", "managed", "owned",
    "implemented", "optimized", "drove", "spearheaded", "won", "wrote",
    "shipped", "grew", "cut", "automated", "trained", "mentored",
    "negotiated", "closed", "migrated", "scaled"];
  const STAR_MARKERS = {
    Situation: ["when i was", "while working", "during my", "at my previous",
      "last year", "in my final year", "back when", "during the"],
    Task: ["responsible for", "my goal was", "i had to", "needed to",
      "my task", "was asked to", "objective was", "expected to"],
    Action: ["i built", "i decided", "i implemented", "i created", "first i",
      "then i", "i designed", "i wrote", "i led", "i set up", "i chose"],
    Result: ["result", "improved", "reduced", "increased", "saved", "finally",
      "in the end", "as a result", "ended up", "achieved", "%", "percent"],
  };
  const NUM_RE = /\d+(?:\.\d+)?\s*(?:%|percent|per cent)|\$\s?\d+|\d+(?:\.\d+)?\s*(?:k|x|hours?|days?|weeks?|months?|users?|clients?|projects?)\b/g;
  const r3 = x => Math.round(x * 1000) / 1000;
  const rep = (s, a, b) => s.split(a).join(b);

  function firstNameUnused() { return "the candidate"; }

  function personalize(template, skills, fallbacks) {
    const s = skills.concat(fallbacks);
    let out = template;
    if (out.includes("{skill1}")) out = rep(out, "{skill1}", s.length > 0 ? s[0] : "your main tool");
    if (out.includes("{skill2}")) out = rep(out, "{skill2}", s.length > 1 ? s[1] : "a second skill");
    if (out.includes("{skill}")) out = rep(out, "{skill}", s.length ? s[0] : "your main tool");
    return out;
  }

  function generate(text, role = null, count = 12) {
    const words = tk(text);
    if (words.length < 30) {
      return { ok: false, error: "Need at least ~30 words of resume text to generate personalized questions. Load your resume in the Studio first." };
    }
    const fields = ENG.careers.matchFields(text, 1).top_fields;
    const topField = (role && FIELD_QUESTIONS[role]) ? role : (fields.length ? fields[0].field : null);
    const skills = [...ENG.careers.extractSkills(text)].sort().slice(0, 6);
    const fieldSkills = skills.length ? skills : ["your core skill"];
    const qs = [];

    qs.push({
      id: "q-resume", category: "About your resume",
      question: "Walk me through your resume — I see experience with "
        + (skills.slice(0, 3).length ? skills.slice(0, 3).join(", ") : "your main skills")
        + ". What are you strongest in?",
      tip: "Connect the dots: don't re-read sections, tell the story of your growth.",
      model: "My background centers on " + fieldSkills[0]
        + " — I started with the fundamentals, then applied them in projects where I delivered measurable results. My strongest area is " + fieldSkills[0]
        + "; for example, [your best project + one number].",
    });

    BEHAVIORAL.forEach((item, i) => {
      let model = rep(rep(rep(rep(rep(item.model, "{role}", topField || "professional"),
        "{achievement}", "[your biggest achievement + a number]"),
        "{challenge}", "[a real obstacle you faced]"),
        "{approach}", "[the method you used]"),
        "{result}", "[the measurable outcome]");
      model = rep(model, "{why}", "[what this company offers that you want]");
      qs.push({ id: "q-beh-" + i, category: "Behavioral",
        question: item.question || item.q, tip: item.tip,
        model: personalize(model, skills, fieldSkills) });
    });

    SITUATIONAL.forEach((item, i) => {
      const model = rep(item.model, "{achievement}", "[what you delivered under pressure]");
      qs.push({ id: "q-sit-" + i, category: "Situational",
        question: item.q, tip: item.tip, model: personalize(model, skills, fieldSkills) });
    });

    const bank = FIELD_QUESTIONS[topField] || GENERIC_TECHNICAL;
    bank.forEach((q, i) => {
      qs.push({ id: "q-tech-" + i, category: "Technical · " + (topField || "General"),
        question: personalize(q, skills, fieldSkills),
        tip: "Structure: direct answer first → concrete example from YOUR experience → the 'why'/trade-offs → measurable result.",
        model: "Direct answer in one sentence, then: \"In my project using " + fieldSkills[0]
          + ", I [what you did], which [result]. The trade-off I considered was [alternative] — I chose this because [reason].\"" });
    });

    const out = qs.slice(0, Math.max(1, count));
    return { ok: true, field: topField || "General", skills, count: out.length, questions: out };
  }

  /* ---------------- scoring ---------------- */
  const STOP = new Set(["this", "that", "with", "have", "from", "your", "about", "what",
    "when", "where", "their", "there", "would", "could", "should", "them",
    "they", "you", "and", "the", "for", "are", "was", "were", "how"]);

  function countPhrases(text, phrases) {
    const low = (text || "").toLowerCase();
    const hits = {};
    for (const p of phrases) {
      const re = new RegExp("(?<![a-z'])" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![a-z'])", "g");
      const c = (low.match(re) || []).length;
      if (c) hits[p] = c;
    }
    return hits;
  }

  function starCheck(low) {
    const found = {};
    for (const [part, markers] of Object.entries(STAR_MARKERS))
      found[part] = markers.some(m => low.includes(m));
    return found;
  }

  function relevance(question, answer, roleSkills) {
    const qWords = new Set(tk(question).filter(w => w.length > 4 && !STOP.has(w)));
    const aWords = new Set(tk(answer));
    const al = " " + (answer || "").toLowerCase() + " ";
    const skillHits = (roleSkills || []).filter(s => al.includes(s.toLowerCase()));
    let inter = 0;
    for (const w of qWords) if (aWords.has(w)) inter++;
    const qOverlap = inter / Math.max(qWords.size, 1);
    return [Math.min(1, qOverlap * 1.6), skillHits];
  }

  function score(question, answer, roleSkills = null, category = "", durationSec = null) {
    const words = tk(answer);
    const n = words.length;
    if (n < 10) return { ok: false, error: "Answer too short to evaluate (10+ words, aim for 60–120)." };
    const low = (answer || "").toLowerCase();

    // structure/length
    let length;
    if (n < 30) length = n / 30 * 0.55;
    else if (n <= 160) length = Math.min(1, 0.55 + 0.45 * (n <= 70 ? (n - 30) / 40 : 1.0));
    else length = Math.max(0.35, 1.0 - (n - 160) / 300);
    length = r3(Math.min(1, Math.max(0, length)));

    // delivery
    const fillerHits = countPhrases(low, FILLERS);
    const fillerCount = Object.values(fillerHits).reduce((a, b) => a + b, 0);
    const hedgeHits = countPhrases(low, HEDGES);
    const hedgeCount = Object.values(hedgeHits).reduce((a, b) => a + b, 0);
    const per100 = (fillerCount + 0.6 * hedgeCount) / Math.max(n, 1) * 100;
    let delivery = r3(Math.max(0, Math.min(1, 1 - per100 / 8)));

    // confidence
    const powerHits = POWER.filter(p => new RegExp("\\b" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(low));
    const metricHits = low.match(NUM_RE) || [];
    let confidence = Math.min(1, 0.28 * powerHits.length + 0.24 * metricHits.length
      + (low.includes("i'm confident") || low.includes("i am confident") ? 0.15 : 0)
      - 0.10 * hedgeCount);
    confidence = r3(Math.max(0, confidence));

    // completeness (STAR or technical specificity)
    const star = starCheck(low);
    const starGot = Object.values(star).filter(Boolean).length;
    const isTechnical = (category || "").toLowerCase().startsWith("technical");
    let relRatio, skillHits, completeness;
    if (isTechnical) {
      [relRatio, skillHits] = relevance(question, answer, roleSkills);
      completeness = r3(Math.min(1, 0.4 + 0.3 * relRatio + 0.15 * metricHits.length + 0.15 * (skillHits.length ? 1 : 0)));
    } else {
      completeness = r3(0.25 * starGot);
      [relRatio, skillHits] = relevance(question, answer, roleSkills);
    }

    // relevance (floored for open/personal questions)
    if (!isTechnical) relRatio = Math.max(relRatio, 0.5);
    const rel = r3(relRatio);

    // pace (voice only)
    let pace = null;
    if (durationSec && durationSec > 3) {
      const wpm = Math.round(n / durationSec * 60);
      let paceScore;
      if (wpm >= 110 && wpm <= 170) paceScore = 1.0;
      else if ((wpm >= 90 && wpm < 110) || (wpm > 170 && wpm <= 190)) paceScore = 0.7;
      else if ((wpm >= 70 && wpm < 90) || (wpm > 190 && wpm <= 210)) paceScore = 0.4;
      else paceScore = 0.15;
      pace = { wpm, score: paceScore };
    }

    const weights = { structure: 0.18, delivery: 0.22, confidence: 0.20, completeness: 0.22, relevance: 0.18 };
    const parts = { structure: length, delivery, confidence, completeness, relevance: rel };
    if (pace) parts.delivery = r3(0.6 * delivery + 0.4 * pace.score);
    const total = Math.round(100 * Object.keys(weights).reduce((s, k) => s + weights[k] * parts[k], 0));

    let band, color;
    if (total >= 80) { band = "Interview-ready"; color = "quality"; }
    else if (total >= 60) { band = "Solid — polish the details"; color = "good"; }
    else if (total >= 40) { band = "Needs practice"; color = "warn"; }
    else { band = "Start over with the structure below"; color = "risk"; }

    const feedback = [];
    if (n < 45) feedback.push("Too short — interviewers want substance. Aim for 60–120 words.");
    else if (n > 190) feedback.push("Too long — cut to the essential story; ~90 seconds max when speaking.");
    if (fillerCount) {
      const top = Object.entries(fillerHits).sort((a, b) => b[1] - a[1]).slice(0, 3);
      feedback.push("Filler words (" + top.map(([w, c]) => '"' + w + '" ×' + c).join(", ")
        + ") — pause silently instead; it sounds MORE confident.");
    }
    if (hedgeCount) feedback.push("Hedging language (" + Object.keys(hedgeHits).sort().slice(0, 3).join(", ")
      + ") weakens your answer. State things directly.");
    if (!metricHits.length) feedback.push("No numbers anywhere — one metric (% saved, users reached, time cut) makes an answer 3× more believable.");
    if (!isTechnical && starGot < 4) {
      const missing = Object.keys(star).filter(k => !star[k]);
      feedback.push("STAR structure incomplete — missing: " + missing.join(", ") + ".");
    }
    if (powerHits.length) feedback.push("Good power verbs: " + powerHits.slice(0, 5).join(", ") + ". ✔");
    if (skillHits.length) feedback.push("Nice — you referenced role skills: " + skillHits.slice(0, 4).join(", ") + ". ✔");
    if (pace && pace.score < 0.7) feedback.push("Speaking pace " + pace.wpm + " wpm — ideal is 110–170. "
      + (pace.wpm > 170 ? "Slow down and breathe." : "Pick up the energy a bit."));

    return { ok: true, score: total, band, color, parts, weights,
      words: n, fillers: fillerHits, hedges: hedgeHits,
      power_verbs: powerHits.slice(0, 6), metrics_found: metricHits.slice(0, 5),
      star: isTechnical ? null : star, skill_hits: skillHits, pace, feedback };
  }

  return { generate, score, FIELDS: Object.keys(FIELD_QUESTIONS) };
})();


/* ============================================================
   8. JD MATCH & TAILORING — exact port of app/services/jd_match.py
   ============================================================ */
ENG.jdMatch = (() => {
  const STOP = new Set(("about above across after again against along also and another any are around " +
    "because been before being below between both but can cannot could day did does doing don down during " +
    "each either etc every few for from further had has have having her here hers him his how however into " +
    "its itself just like more most much must nor not now off once only other our ours out over own per " +
    "plus same she should some such than that the their them then there these they this those through too " +
    "under until upon very was were what when where which while who whom why will with within without would " +
    "you your years year role team work working ability strong join help looking seek seeking required " +
    "requirements responsibilities candidate ideal opportunity company business good great new well make " +
    "made take part time ever include including related relevant knowledge understanding familiarity " +
    "familiar bonus essential preferred needed various using used use experience experienced services " +
    "service development").split(" "));
  const YEARS_RE = /(\d+)\s*\+?\s*(?:years?|yrs?)/gi;
  const TECH_CASING = { mysql: "MySQL", postgresql: "PostgreSQL", mongodb: "MongoDB",
    javascript: "JavaScript", typescript: "TypeScript", python: "Python",
    opencv: "OpenCV", pytorch: "PyTorch", tensorflow: "TensorFlow",
    github: "GitHub", linkedin: "LinkedIn", nodejs: "Node.js",
    "scikit-learn": "scikit-learn", powerpoint: "PowerPoint",
    java: "Java", react: "React", angular: "Angular", vue: "Vue",
    flask: "Flask", django: "Django", docker: "Docker", git: "Git",
    linux: "Linux", kubernetes: "Kubernetes", numpy: "NumPy",
    excel: "Excel", tally: "Tally", figma: "Figma", matlab: "MATLAB",
    autocad: "AutoCAD", photoshop: "Photoshop", illustrator: "Illustrator" };
  const ACRONYMS = { sql: "SQL", api: "API", rest: "REST", html: "HTML", css: "CSS",
    aws: "AWS", gcp: "GCP", nlp: "NLP", llm: "LLM", "ci/cd": "CI/CD",
    it: "IT", ui: "UI", ux: "UX", seo: "SEO", crm: "CRM", hr: "HR" };
  const pretty = sk => TECH_CASING[sk] || ACRONYMS[sk] || sk.replace(/\b[a-z]/g, c => c.toUpperCase());
  const r3 = x => Math.round(x * 1000) / 1000;

  function phraseCount(textLow, phrase) {
    const re = new RegExp("(?<![a-z])" + escReg(phrase) + "(?![a-z])", "g");
    return (textLow.match(re) || []).length;
  }
  function contentTerms(text, n, exclude) {
    const freq = {};
    const excl = new Set(exclude || []);
    for (const w of tk(text))
      if (w.length > 4 && !STOP.has(w) && !excl.has(w)) freq[w] = (freq[w] || 0) + 1;
    return Object.entries(freq)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, n).map(e => e[0]);
  }
  function yearsAll(text) {
    const out = []; let m;
    YEARS_RE.lastIndex = 0;
    while ((m = YEARS_RE.exec(text || "")) !== null) out.push(parseInt(m[1], 10));
    return out;
  }
  const yearsRequired = t => { const y = yearsAll(t); return y.length ? Math.max(...y) : null; };
  const yearsHave = t => { const y = yearsAll(t); return y.length ? Math.max(...y) : 0; };

  function analyzeJD(jd) {
    const words = tk(jd);
    if (words.length < 25)
      return { ok: false, error: "Paste the full job description (25+ words) — the more complete it is, the sharper the match." };
    const skills = [...ENG.careers.extractSkills(jd)].sort();
    const fields = ENG.careers.matchFields(jd, 1).top_fields;
    return { ok: true, jd_skills: skills, jd_terms: contentTerms(jd, 12, skills),
      seniority_years: yearsRequired(jd), field: fields.length ? fields[0].field : null,
      jd_words: words.length };
  }

  function match(resume, jd) {
    if (tk(resume).length < 30)
      return { ok: false, error: "Resume text too short to match — load your resume first (30+ words)." };
    const ja = analyzeJD(jd);
    if (!ja.ok) return ja;

    const rskills = [...ENG.careers.extractSkills(resume)].sort();
    const jskills = ja.jd_skills;
    const jdLow = (jd || "").toLowerCase();
    const resLow = (resume || "").toLowerCase();

    const matched = jskills.filter(s => rskills.includes(s))
      .sort((a, b) => phraseCount(jdLow, b) - phraseCount(jdLow, a) || (a < b ? -1 : a > b ? 1 : 0));
    const missing = jskills.filter(s => !rskills.includes(s))
      .sort((a, b) => phraseCount(jdLow, b) - phraseCount(jdLow, a) || (a < b ? -1 : a > b ? 1 : 0));
    const coverage = jskills.length ? matched.length / jskills.length : null;

    const terms = ja.jd_terms;
    const termsHit = terms.filter(t => phraseCount(resLow, t) > 0);
    const termsMiss = terms.filter(t => !termsHit.includes(t));
    const termCov = terms.length ? termsHit.length / terms.length : null;

    const rfields = ENG.careers.matchFields(resume, 1).top_fields;
    const rfield = rfields.length ? rfields[0].field : null;
    const jfield = ja.field || rfield || "Software Engineering";
    let fieldAlign;
    if (!ja.field || !rfield) fieldAlign = 0.5;
    else fieldAlign = ja.field === rfield ? 1.0 : 0.4;

    const reqYears = ja.seniority_years;
    const haveYears = yearsHave(resume);
    let seniority, seniorityNote;
    if (reqYears === null) {
      seniority = 1.0; seniorityNote = "No explicit years requirement detected.";
    } else if (haveYears >= reqYears) {
      seniority = 1.0; seniorityNote = "JD asks " + reqYears + "+ years — your resume indicates " + haveYears + ". ✔";
    } else {
      seniority = r3(Math.max(0.2, haveYears / reqYears));
      seniorityNote = "JD asks " + reqYears + "+ years — your resume shows ~" + haveYears + ". Make projects/internships count visibly.";
    }

    let score, weights;
    if (coverage !== null) {
      score = 100 * (0.55 * coverage + 0.20 * (termCov || 0) + 0.15 * fieldAlign + 0.10 * seniority);
      weights = { skill_coverage: 0.55, keyword_coverage: 0.20, field_alignment: 0.15, seniority: 0.10 };
    } else {
      score = 100 * (0.65 * (termCov || 0) + 0.25 * fieldAlign + 0.10 * seniority);
      weights = { keyword_coverage: 0.65, field_alignment: 0.25, seniority: 0.10 };
    }
    score = Math.round(score);

    let band, color;
    if (score >= 78) { band = "Strong match — apply now"; color = "quality"; }
    else if (score >= 58) { band = "Competitive — tailor & apply"; color = "good"; }
    else if (score >= 38) { band = "Stretch — close the key gaps"; color = "warn"; }
    else { band = "Bridge the gap first"; color = "risk"; }

    const parts = { skill_coverage: coverage !== null ? r3(coverage) : null,
      keyword_coverage: termCov !== null ? r3(termCov) : null,
      field_alignment: fieldAlign, seniority };

    const topMatched = matched.slice(0, 4).map(pretty);
    const headTerms = terms.length >= 2 ? terms.slice(0, 2) : terms.concat(["real projects"]);
    const summary = jfield + " professional skilled in "
      + (topMatched.length
         ? topMatched.slice(0, -1).join(", ") + (topMatched.length > 1 ? " and " : "") + topMatched[topMatched.length - 1]
         : "my core stack")
      + ", focused on " + headTerms[0] + (headTerms[1] ? " and " + headTerms[1] : "")
      + ". Ready to deliver from week one.";
    const weave = [];
    for (const sk of matched.slice(0, 3))
      weave.push({ skill: pretty(sk), kind: "strengthen",
        tip: "Move “" + pretty(sk) + "” from your skills list into a top bullet — with a metric (“Used "
           + pretty(sk) + " to cut X by N%”). JDs reward proof, not claims." });
    for (const sk of missing.slice(0, 6))
      weave.push({ skill: pretty(sk), kind: "add-if-true",
        tip: "Add a bullet proving “" + pretty(sk) + "” ONLY if you can defend it in the interview — e.g. “Built/used "
           + pretty(sk) + " to do X”. Never claim skills you lack." });

    return { ok: true, score, band, color, parts, weights,
      matched_skills: matched, missing_skills: missing,
      jd_field: jfield, resume_field: rfield,
      keywords_hit: termsHit, keywords_missing: termsMiss,
      seniority_note: seniorityNote, years: { required: reqYears, resume: haveYears },
      tailor: { summary_suggestion: summary, weave,
        honesty_note: "Matching ≠ faking. These edits surface the relevant truth about you and translate your real experience into this job's language — never add skills you can't demonstrate." } };
  }

  return { match, analyzeJD, pretty };
})();

/* ============================================================
   5b. COVER LETTER GENERATOR — exact port of
   app/services/cover_letter.py (parity-enforced by tests)
   ============================================================ */
ENG.coverLetter = (() => {
  const splitPy = ENG._lex.splitPy;
  const pretty = ENG.jdMatch.pretty;
  const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
  const PHONE_RE = /\+?\d[\d()\- ]{8,}\d/;
  const BULLET_RE = /^[•·\-*–—\s]+/;
  const METRIC_RE = /(\d+\s?%|₹\s?[\d,]+|\$\s?[\d,]+|\b\d+(?:\.\d+)?\s?(?:k|lakh|crore)s?\b|\b\d{2,}\b|\b\d+(?:\.\d+)?\s+(?:users?|customers?|clients?|projects?|members?|students?|teams?|hours?|events?|campaigns?)\b)/i;
  const BRACKET_RE = /\[[^\]]+\]/g;
  const CONTACT_HINT = /\b(phone|email|e-mail|contact|mob|tel|address)\b/i;

  const ROLE_TITLES = [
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
  ];
  const TITLE_FIX = {
    "ui/ux designer": "UI/UX Designer", "ux designer": "UX Designer",
    "product designer": "Product Designer", "seo analyst": "SEO Analyst",
    "hr executive": "HR Executive", "hr manager": "HR Manager",
    "ml engineer": "ML Engineer", "ai engineer": "AI Engineer",
    "site reliability engineer": "Site Reliability Engineer (SRE)",
  };
  const FIELD_TITLE = {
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
  };
  const HONESTY_NOTE = "Built only from facts found in your resume (plus the JD you pasted) — nothing " +
    "invented. Anything in [brackets] is a gap for you to fill with something true, or delete. " +
    "Never let a letter claim work you haven't done: it collapses in the interview.";

  const phraseCount = (low, phrase) =>
    (low.match(new RegExp("(?<![a-z])" + escReg(phrase) + "(?![a-z])", "g")) || []).length;
  const titleCase = p => TITLE_FIX[p] || p.replace(/\b[a-z]/g, c => c.toUpperCase());

  function guessRole(jdLow) {
    let best = null, bestN = 0;
    for (const t of [...ROLE_TITLES].sort()) {
      const n = phraseCount(jdLow, t);
      if (n > bestN) { best = t; bestN = n; }
    }
    return best ? titleCase(best) : null;
  }

  function clip(s, limit) {
    limit = limit || 176;
    s = s.trim();
    if (s.length <= limit) return s;
    let out = "";
    for (const w of s.split(/\s+/)) {
      const cand = (out + " " + w).trim();
      if (cand.length > limit) break;
      out = cand;
    }
    return out + " …";
  }

  function achievements(text, k) {
    const out = [];
    for (const s of splitPy(text)) {
      const t = s.replace(BULLET_RE, "").trim();
      if (EMAIL_RE.test(t) || CONTACT_HINT.test(t)) continue;
      if (tk(t).length >= 4 && METRIC_RE.test(t)) out.push(clip(t));
      if (out.length >= k) break;
    }
    return out;
  }

  const skillList = d => !d.length ? "[your core skills — list only the real ones]"
    : d.length === 1 ? d[0]
    : d.slice(0, -1).join(", ") + " and " + d[d.length - 1];

  function why(p) {
    const l = p.toLowerCase();
    if (l.includes("your name")) return "Put your real name — it appears at the top and in the sign-off.";
    if (l === "[date]") return "Add the date you actually send it.";
    if (l === "[company]") return "Paste the real company name — it appears in the address block and the body.";
    if (l === "[email]" || l === "[phone]") return "Add contact details a recruiter can really reach you on.";
    if (l.includes("measurable result")) return "Add a second TRUE achievement with a number. If you can't defend it in an interview, delete the bullet.";
    if (l.includes("project or responsibility")) return "Name one thing you genuinely built or owned — truth only.";
    if (l.includes("genuine, specific reason")) return "One honest line about why THIS company — genuine specifics get read, flattery gets skimmed.";
    if (l.includes("core skills")) return "List only skills you can demonstrate on demand.";
    if (l.includes("key requirement")) return "Copy the top requirement straight out of the JD.";
    if (l.includes("exact title")) return "Use the exact job title from the posting.";
    return "Fill this with something true — or delete it.";
  }

  function generate(resumeText, o) {
    o = o || {};
    if (tk(resumeText || "").length < 25)
      return { ok: false, error: "Load a fuller resume (25+ words) first — upload it or use Paste text." };
    let name = (o.name || "").trim();
    let company = (o.company || "").trim();
    let role = (o.role || "").trim();
    const jdText = (o.jd || "").trim();

    const rskills = [...ENG.careers.extractSkills(resumeText)].sort();
    const rfields = ENG.careers.matchFields(resumeText, 1).top_fields;
    const rfield = rfields.length ? rfields[0].field : null;

    let jdUsed = false, matched = [], jdTerms = [], jfield = null;
    const ja = tk(jdText).length >= 25 ? ENG.jdMatch.analyzeJD(jdText) : null;
    if (ja && ja.ok) {
      jdUsed = true;
      jdTerms = ja.jd_terms;
      jfield = ja.field;
      const jdLow = jdText.toLowerCase();
      matched = ja.jd_skills.filter(s => rskills.includes(s))
        .sort((a, b) => phraseCount(jdLow, b) - phraseCount(jdLow, a) || (a < b ? -1 : a > b ? 1 : 0));
    }

    if (!role && jdUsed) role = guessRole(jdText.toLowerCase()) || "";
    if (!role) role = FIELD_TITLE[rfield || jfield || ""] || "";
    if (!role) role = "[Role — paste the exact title]";
    if (!company) company = "[Company]";

    const field = rfield || jfield;
    const fieldDisp = field ? field.toLowerCase() : null;

    const disps = (matched.length ? matched.slice(0, 3) : rskills.slice(0, 3)).map(pretty);
    const skillsStr = skillList(disps);

    const achs = achievements(resumeText, 2);

    const em = resumeText.match(EMAIL_RE);
    const pm = resumeText.match(PHONE_RE);
    const contact = (em ? em[0] : "[Email]") + " · " + (pm ? pm[0].trim() : "[Phone]");

    const t1 = jdUsed && jdTerms.length > 0 ? jdTerms[0] : "[key requirement from the JD]";
    const t2 = jdUsed && jdTerms.length > 1 ? jdTerms[1] : "[key requirement from the JD]";

    let p1 = "I am excited to apply for the " + role + " position at " + company + ".";
    p1 += fieldDisp
      ? " With a background in " + fieldDisp + ", I bring hands-on experience in " + skillsStr + "."
      : " I bring hands-on experience in " + skillsStr + ".";
    if (jdUsed) p1 += " Your posting's focus on " + t1 + " and " + t2 + " is exactly the work I do best.";

    let p2;
    if (achs.length) {
      const items = achs.slice();
      if (items.length === 1)
        items.push("[One more true, measurable result — only what you can defend in an interview]");
      p2 = "A few facts from my recent work:\n" + items.map(a => "• " + a).join("\n");
    } else {
      p2 = "In my recent work I have applied " + skillsStr +
           " on [one real project or responsibility — name it honestly].";
    }

    const p3 = jdUsed
      ? "What draws me to " + company + " is the chance to work on " + t1 + " with a team that cares about " + t2 + "."
      : "What draws me to " + company + " is [one genuine, specific reason — a product, mission or person you admire].";

    const p4 = "I would welcome the chance to discuss how I can contribute to your team's goals. " +
               "Thank you for your time and consideration.";

    const blocks = [
      (name || "[Your Name]") + "\n" + contact,
      "[Date]",
      "Hiring Manager\n" + company,
      "Dear Hiring Manager,",
      p1, p2, p3, p4,
      "Warm regards,\n" + (name || "[Your Name]"),
    ];
    const letter = blocks.join("\n\n");

    const seen = new Set(), placeholders = [];
    for (const m of letter.match(BRACKET_RE) || [])
      if (!seen.has(m)) { seen.add(m); placeholders.push(m); }
    const checklist = placeholders.map(p => ({ placeholder: p, why: why(p) }));

    return {
      ok: true, letter, placeholders, checklist,
      stats: { words: tk(letter).length, facts_used: achs.length, skills_referenced: disps.length,
               placeholders: placeholders.length, jd_tailored: jdUsed },
      meta: { role, company, field, jd_used: jdUsed },
      honesty_note: HONESTY_NOTE,
    };
  }

  return { generate };
})();

/* ============================================================
   5c. ATS RESUME TEMPLATES — exact port of
   app/services/ats_templates.py (parity-enforced by tests)
   ============================================================ */
ENG.ats = (() => {
  const SECTION_ALIASES = ENG.checker.SECTION_ALIASES;
  const SECTION_TEMPLATES = ENG.fixer.SECTION_TEMPLATES;
  const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
  const PHONE_RE = /\+?\d[\d()\- ]{8,}\d/;
  const LINK_RE = /(?:https?:\/\/[^\s,]+|linkedin\.com\/[^\s,]+|github\.com\/[^\s,]+)/gi;
  const LINK_ONE = /(?:https?:\/\/[^\s,]+|linkedin\.com\/[^\s,]+|github\.com\/[^\s,]+)/i;
  const BULLET_RE = /^[•·\-*▪◦–—]+\s*/;

  const CANON = {};
  for (const [k, aliases] of Object.entries(SECTION_ALIASES))
    for (const a of aliases) CANON[a] = k;
  const EXTRA = {
    "professional summary": "summary", "career objective": "summary",
    "career summary": "summary", "executive summary": "summary",
    "key skills": "skills", "skill set": "skills", "my skills": "skills",
    "tech stack": "skills", "core skills": "skills",
    "employment": "experience", "internships": "experience",
    "professional background": "experience",
    "achievements": "achievements", "awards": "achievements",
    "accomplishments": "achievements", "honors": "achievements",
    "honours": "achievements",
  };
  for (const [a, k] of Object.entries(EXTRA)) if (!(a in CANON)) CANON[a] = k;

  const CANON_ORDER = ["summary", "experience", "education", "skills", "projects",
                       "certifications", "achievements"];
  const CANON_TITLE = {};
  for (const k of CANON_ORDER) CANON_TITLE[k] = k.charAt(0).toUpperCase() + k.slice(1);
  const CORE_SECTIONS = ["summary", "experience", "education", "skills"];

  const TEMPLATES = {
    classic: {
      name: "Classic ATS",
      blurb: "The safe default — single column, standard headings, reverse order. Parses in every ATS we could test against.",
      order: ["summary", "experience", "education", "skills", "projects", "certifications", "achievements"],
      header_case: "upper", bullet: "• ", skills_join: null, name_case: "upper",
    },
    technical: {
      name: "Technical / Engineering",
      blurb: "Skills-first layout for engineering & data roles — the stack lands before the story.",
      order: ["summary", "skills", "experience", "projects", "education", "certifications", "achievements"],
      header_case: "upper", bullet: "- ", skills_join: null, name_case: "title",
    },
    fresher: {
      name: "Fresher / Graduate",
      blurb: "Education-first for students and fresh graduates — degree, skills and projects lead.",
      order: ["summary", "education", "skills", "projects", "experience", "certifications", "achievements"],
      header_case: "title", bullet: "• ", skills_join: null, name_case: "upper",
    },
    compact: {
      name: "Compact One-Pager",
      blurb: "Dense single-page layout for 8+ years of experience — skills inline, zero wasted lines.",
      order: ["summary", "experience", "skills", "education", "projects", "certifications", "achievements"],
      header_case: "upper", bullet: "– ", skills_join: " · ", name_case: "upper",
    },
  };
  const TEMPLATE_IDS = Object.keys(TEMPLATES);

  const NOTE = "ATS-safe = single column, standard section headings, no tables, text boxes or graphics. " +
    "Templates never invent content — they only rearrange your own lines. " +
    "[Bracketed] lines are fill-in templates: replace them with the truth before applying.";

  const canonKey = line => CANON[line.trim().toLowerCase().replace(/:+$/, "").trim()];

  const pyTitle = s => s.toLowerCase().replace(/(^|[^A-Za-z])([A-Za-z])/g, (m, p, c) => p + c.toUpperCase());

  function guessName(lines) {
    for (const line of lines.slice(0, 6)) {
      const s = line.trim();
      const words = s.split(/\s+/).filter(Boolean);
      if (words.length >= 2 && words.length <= 4 && !/[@\d•]/.test(s) &&
          words.filter(w => /^[A-Za-z]+$/.test(w)).every(w => w.charAt(0) === w.charAt(0).toUpperCase()))
        return pyTitle(s);
    }
    return "Resume";
  }

  function parseResume(text) {
    text = text || "";
    const lines = text.split(/\r?\n/);
    const em = text.match(EMAIL_RE);
    const pm = text.match(PHONE_RE);
    const links = [];
    LINK_RE.lastIndex = 0;
    let m;
    while ((m = LINK_RE.exec(text)) !== null) {
      const l = m[0].replace(/\.+$/, "");
      if (!links.includes(l)) links.push(l);
      if (links.length >= 3) break;
    }

    const sections = [], secMap = {}, preamble = [];
    let cur = null, seenHeader = false;
    for (const raw of lines) {
      const line = raw.trim().replace(/\s+/g, " ");
      if (!line) continue;
      const key = canonKey(line);
      if (key) {
        seenHeader = true;
        if (secMap[key]) cur = secMap[key];
        else { cur = { key, items: [] }; secMap[key] = cur; sections.push(cur); }
        continue;
      }
      if (!seenHeader) {
        if (EMAIL_RE.test(line) || LINK_ONE.test(line) || (PHONE_RE.test(line) && line.length <= 25))
          continue;
        preamble.push(line);
        continue;
      }
      if (!cur) continue;
      const subbed = line.replace(BULLET_RE, "");
      if (BULLET_RE.test(line) && /^[A-Za-z0-9(]/.test(subbed)) cur.items.push(["b", subbed.trim()]);
      else cur.items.push(["p", line]);
    }

    let name = guessName(lines);
    if (!name || name === "Resume") name = null;
    const pre = name ? preamble.filter(t => t.toLowerCase() !== name.toLowerCase()) : preamble;

    return { name, email: em ? em[0] : null, phone: pm ? pm[0].trim() : null,
             links, preamble: pre, sections };
  }

  function scaffoldMissing(parsed) {
    const present = new Set(parsed.sections.map(s => s.key));
    const added = [];
    for (const key of CORE_SECTIONS) {
      if (present.has(key)) continue;
      const items = SECTION_TEMPLATES[key].split("\n")
        .filter(l => l.trim() && canonKey(l) !== key)
        .slice(0, 2).map(l => ["p", l.trim()]);
      const sec = { key, items: items.length ? items : [["p", "[Fill this section truthfully]"]] };
      let idx = parsed.sections.length;
      for (let i = 0; i < parsed.sections.length; i++)
        if (CANON_ORDER.indexOf(parsed.sections[i].key) > CANON_ORDER.indexOf(key)) { idx = i; break; }
      parsed.sections.splice(idx, 0, sec);
      added.push(key);
    }
    return added;
  }

  function render(parsed, templateId) {
    const t = TEMPLATES[templateId];
    const out = [];
    const name = parsed.name || "[Your Name]";
    out.push(t.name_case === "upper" ? name.toUpperCase() : name);
    const contact = [parsed.email, parsed.phone].concat(parsed.links).filter(Boolean).join(" · ");
    if (contact) out.push(contact);
    for (const tag of (parsed.taglines || [])) out.push(tag);

    const order = {};
    t.order.forEach((k, i) => { order[k] = i; });
    const secs = parsed.sections.slice().sort((a, b) => (order[a.key] ?? 99) - (order[b.key] ?? 99));
    for (const s of secs) {
      if (!s.items.length) continue;
      out.push("");
      const title = CANON_TITLE[s.key];
      out.push(t.header_case === "upper" ? title.toUpperCase() : title);
      if (t.skills_join && s.key === "skills") {
        out.push(s.items.map(it => it[1]).join(t.skills_join));
        continue;
      }
      for (const [kind, x] of s.items) out.push(kind === "b" ? t.bullet + x : x);
    }
    return out.join("\n").replace(/^\n+|\n+$/g, "") + "\n";
  }

  function verify(rendered, templateId) {
    const rp = parseResume(rendered);
    const found = rp.sections.map(s => s.key);
    const order = {};
    TEMPLATES[templateId].order.forEach((k, i) => { order[k] = i; });
    const ordered = found.slice().sort((a, b) => (order[a] ?? 99) - (order[b] ?? 99));
    const coreOk = ["summary", "experience", "education", "skills"].every(k => found.includes(k));
    return {
      reparsed_sections: ordered, count: ordered.length, core_ok: coreOk,
      message: coreOk
        ? `✅ Verified machine-parseable: re-parsed the rendered file and detected ${ordered.length} section(s) including all 4 core ones.`
        : `⚠️ Re-parse detected ${ordered.length} section(s); a core section heading may be missing — check the [bracketed] scaffolds.`,
    };
  }

  function build(text, templateId) {
    text = (text || "").trim();
    if (!TEMPLATES[templateId])
      return { ok: false, error: "Unknown template. Pick one of: " + TEMPLATE_IDS.join(", ") + "." };
    if (tk(text).length < 25)
      return { ok: false, error: "Load a fuller resume (25+ words) first — upload it or use Paste text." };

    const parsed = parseResume(text);
    const unguided = !parsed.sections.length && parsed.preamble.length > 0;
    if (unguided) {
      parsed.sections = [{ key: "experience", items: parsed.preamble.map(l => ["p", l]) }];
      parsed.taglines = [];
    } else {
      parsed.taglines = parsed.preamble.slice(0, 2);
    }
    const added = scaffoldMissing(parsed);
    const rendered = render(parsed, templateId);
    const ver = verify(rendered, templateId);

    return {
      ok: true,
      template: { id: templateId, name: TEMPLATES[templateId].name, blurb: TEMPLATES[templateId].blurb },
      templates: TEMPLATE_IDS.map(i => ({ id: i, name: TEMPLATES[i].name, blurb: TEMPLATES[i].blurb })),
      name: parsed.name || "",
      contact_found: { email: !!parsed.email, phone: !!parsed.phone, links: parsed.links.length },
      sections_found: parsed.sections.filter(s => !added.includes(s.key)).map(s => s.key),
      sections_added: added,
      fallback: unguided
        ? "No section headings detected — your lines were placed under EXPERIENCE. Move anything that belongs elsewhere before applying."
        : "",
      rendered,
      words: rendered.split(/\s+/).filter(Boolean).length,
      verification: ver,
      note: NOTE,
    };
  }

  return { build, parseResume, render, verify, TEMPLATES, TEMPLATE_IDS };
})();

if (typeof module !== "undefined" && module.exports) module.exports = ENG;

