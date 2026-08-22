/* jsdom functional test: drives the real preview.html click-by-click. */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync(require("path").join(__dirname, "..", "preview.html"), "utf8");
const fails = [];
const ck = (name, cond, extra) => {
  console.log((cond ? "  ✅ " : "  ❌ ") + name + (cond ? "" : " — " + (extra || "")));
  if (!cond) fails.push(name);
};

const dom = new JSDOM(html, {
  url: "http://demo.local/",
  runScripts: "dangerously",
  resources: "usable",
  pretendToBeVisual: true,
  beforeParse(w) {
    // jsdom has no web stream APIs; borrow Node's so in-browser PDF/DOCX
    // extraction (DecompressionStream) works exactly like in a real browser.
    try {
      const sw = require("stream/web");
      if (!w.DecompressionStream && sw.DecompressionStream) w.DecompressionStream = sw.DecompressionStream;
      if (!w.ReadableStream && sw.ReadableStream) w.ReadableStream = sw.ReadableStream;
    } catch (e) { /* older node */ }
  },
});
const { window } = dom;

/* ---------- stubs for browser APIs jsdom lacks ---------- */
window.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; }
  observe(el) { this.cb([{ isIntersecting: true, target: el }], this); }
  unobserve() {} disconnect() {}
};
window.Element.prototype.scrollIntoView = () => {};
window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
  get: (t, k) => (k === "createLinearGradient" || k === "createConicGradient")
    ? () => ({ addColorStop: () => {} })
    : (typeof k === "string" ? () => {} : undefined),
});
window.URL.createObjectURL = () => "blob:demo";
window.URL.revokeObjectURL = () => {};
window.requestAnimationFrame = cb => setTimeout(cb, 0);

window.addEventListener("load", () => setTimeout(runTests, 300));

async function runTests() {
  const d = window.document;
  console.log("\n=== DEMO FUNCTIONAL TEST (jsdom) ===");

  console.log("— boot —");
  ck("TL toolkit loaded", typeof window.TL === "object");
  ck("ENG engines loaded", typeof window.ENG === "object");
  ck("local bot hook active", typeof window.TL_LOCAL_BOT === "function");
  ck("home route visible by default", !d.querySelector('[data-route="home"]').classList.contains("hidden"));
  ck("other routes hidden", d.querySelector('[data-route="studio"]').classList.contains("hidden"));

  console.log("— router —");
  window.location.hash = "#studio";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  ck("#studio route shows", !d.querySelector('[data-route="studio"]').classList.contains("hidden"));
  ck("#home hides after nav", d.querySelector('[data-route="home"]').classList.contains("hidden"));
  ck("nav link active state", d.querySelector('[data-nav="studio"]').classList.contains("active"));

  console.log("— load sample —");
  d.getElementById("btnSample").click();
  const ta = d.getElementById("resumeText");
  ck("sample text loaded", ta.value.includes("Aarav Sharma"));
  ck("file chip shows", d.getElementById("fileChip").innerHTML.includes("file-chip"));
  ck("engines enabled", !d.getElementById("btnCheck").disabled && !d.getElementById("btnAI").disabled
      && !d.getElementById("btnFix").disabled && !d.getElementById("btnCareer").disabled);

  console.log("— quality check —");
  d.getElementById("btnCheck").click();
  ck("quality panel shows", d.getElementById("resCheck").classList.contains("show"));
  const qScore = d.getElementById("qualityScore").textContent;
  ck("score rendered (expect ~78)", qScore === "78", "got " + qScore);
  ck("grade chip", d.getElementById("gradeChip").textContent.includes("B"));
  ck("issues rendered (≥8)", d.getElementById("issueList").children.length >= 8,
     d.getElementById("issueList").children.length + " issues");
  ck("typo issue present", d.getElementById("issueList").innerHTML.includes("recieved"));

  console.log("— AI detector —");
  d.getElementById("btnAI").click();
  const aiScore = d.getElementById("aiScore").textContent;
  ck("AI panel shows", d.getElementById("resAI").classList.contains("show"));
  ck("AI probability rendered (expect 24%)", aiScore === "24%", "got " + aiScore);
  ck("signals rendered = 6", d.getElementById("aiSignals").children.length === 6,
     d.getElementById("aiSignals").children.length + " signals");
  ck("disclaimer present", d.getElementById("aiDisclaimer").textContent.includes("No AI-text detector"));
  ck("flagged sentences present", d.getElementById("aiSentences").children.length >= 1);

  console.log("— fixer —");
  d.getElementById("btnFix").click();
  const fixHtml = d.getElementById("fixList").innerHTML;
  ck("fix panel shows", d.getElementById("resFix").classList.contains("show"));
  ck("rewrite rendered: Built REST APIs", fixHtml.includes("Built REST APIs with Flask and MySQL"));
  d.getElementById("dlTxt").click();
  ck("download link becomes a blob on click", d.getElementById("dlTxt").href.startsWith("blob:"),
     d.getElementById("dlTxt").href.slice(0, 40));
  ck("fixed text captured for re-check", (window._fixedText || "").includes("Built REST APIs"));
  console.log("— fix → re-check loop —");
  d.getElementById("btnRecheck").click();
  const reScore = parseInt(d.getElementById("qualityScore").textContent, 10);
  ck("fixed resume scores HIGHER (expect > 78)", reScore > 78, "got " + reScore);
  ck("regenerated text landed in the studio textarea",
     d.getElementById("resumeText").value.includes("Built REST APIs"));

  console.log("— auto-regenerate one-click button —");
  d.getElementById("btnSample").click();
  d.getElementById("btnCheck").click();
  ck("regen CTA present on quality panel", !!d.getElementById("btnRegen"));
  d.getElementById("btnRegen").click();
  ck("one click: issues → regenerated resume shown",
     d.getElementById("resFix").classList.contains("show") && d.getElementById("fixEdit").value.length > 100);
  ck("corrected resume is an EDITABLE textarea", d.getElementById("fixEdit").tagName === "TEXTAREA");
  d.getElementById("fixEdit").value += "\nACHIEVEMENTS\nWon MARKERHACKATHON 2024\n";
  d.getElementById("btnRecheck").click();
  ck("re-check uses MY EDITS (marker text flows into studio)",
     d.getElementById("resumeText").value.includes("MARKERHACKATHON"));

  console.log("— careers (on original sample) —");
  d.getElementById("btnSample").click();
  d.getElementById("btnCareer").click();
  ck("career panel shows", d.getElementById("resCareer").classList.contains("show"));
  const fields = d.getElementById("fieldCards").innerHTML;
  ck("top field = Software Engineering", fields.includes("🥇 Software Engineering"), fields.slice(0, 120));
  ck("second field = Data Science", fields.includes("🥈 Data Science &amp; AI"));
  const jobs = d.getElementById("jobList").children.length;
  ck("jobs matched (≥8)", jobs >= 8, jobs + " jobs");
  ck("job cards have companies", d.getElementById("jobList").innerHTML.includes("TechNova"));

  console.log("— jd match panel —");
  window.location.hash = "#studio";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  d.getElementById("btnJD").click();
  ck("JD panel shows", !d.getElementById("resJD").classList.contains("hidden"));
  d.getElementById("btnJDSample").click();
  ck("sample JD loaded", d.getElementById("jdText").value.includes("Software Engineer"));
  d.getElementById("btnJDRun").click();
  ck("JD results show", !d.getElementById("jdOut").classList.contains("hidden"));
  const jdScore = parseInt(d.getElementById("jdScore").textContent, 10);
  ck("JD score rendered (expect ~69)", jdScore >= 55 && jdScore <= 85, "got " + jdScore);
  ck("JD band chip shown", d.getElementById("jdBandChip").textContent.length > 5);
  ck("matched skills chips", d.getElementById("jdMatched").textContent.includes("flask") ||
     d.getElementById("jdMatched").textContent.includes("python"));
  ck("missing skills chips (agile/api)", /agile|api/i.test(d.getElementById("jdMissing").textContent),
     d.getElementById("jdMissing").textContent.slice(0, 60));
  ck("JD sub-score bars rendered", d.querySelectorAll("#jdBars .cat-bar").length === 4);
  ck("tailored summary rendered (editable textarea)",
     d.getElementById("jdSummary").value.length > 40 && d.getElementById("jdSummary").tagName === "TEXTAREA");
  ck("weave rows rendered (strengthen + add-if-true)",
     d.getElementById("jdWeave").textContent.includes("strengthen") &&
     d.getElementById("jdWeave").textContent.includes("add-if-true"));
  ck("honesty note rendered", d.getElementById("jdHonesty").textContent.includes("never add skills"));
  ck("seniority note rendered", d.getElementById("jdSeniority").textContent.includes("years"));
  ck("jd_match in history", JSON.parse(window.localStorage.getItem("tl_hist") || "[]").some(a => a.kind === "jd_match"));
  d.getElementById("jdAgain").click();
  ck("analyze-another resets input", !d.getElementById("jdInputWrap").classList.contains("hidden"));

  console.log("— interview prep (voice path) —");
  const IVANS = JSON.parse(fs.readFileSync(require("path").join(__dirname, "fixtures", "interview_answers.json"), "utf8"));
  window.location.hash = "#interview";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  ck("#interview route shows", !d.querySelector('[data-route="interview"]').classList.contains("hidden"));
  ck("interview meta detects loaded resume", d.getElementById("ivMeta").textContent.includes("words"));
  ck("role select populated (12 fields + auto)", d.getElementById("ivRole").options.length >= 12,
     d.getElementById("ivRole").options.length + " options");
  d.getElementById("ivGen").click();
  ck("12 questions generated", d.querySelectorAll(".ivrow").length === 12,
     d.querySelectorAll(".ivrow").length + " rows");
  ck("board field chip = Software Engineering", d.getElementById("ivField").textContent.includes("Software Engineering"));
  ck("categories present (Behavioral + Technical)",
     d.getElementById("ivBoard").textContent.includes("Behavioral") &&
     d.getElementById("ivBoard").textContent.includes("Technical"));
  ck("personalized question mentions resume skills",
     ["algorithms", "data structures", "docker", "css", "flask", "python"].some(sk =>
       d.getElementById("ivBoard").textContent.toLowerCase().includes(sk)));
  d.querySelector('.ivrow[data-i="1"]').click();   // "Tell me about yourself" (Behavioral)
  ck("practice panel opens", !d.getElementById("ivPractice").classList.contains("hidden"));
  ck("mic button gracefully degraded without SpeechRecognition",
     ["0.45", ".45"].includes(d.getElementById("ivMic").style.opacity),
     "opacity=" + d.getElementById("ivMic").style.opacity);
  const aBox = d.getElementById("ivAnswer");
  aBox.value = IVANS.weak;
  aBox.dispatchEvent(new window.Event("input", { bubbles: true }));
  ck("word counter live", /^2\d words/.test(d.getElementById("ivWords").textContent),
     d.getElementById("ivWords").textContent);
  d.getElementById("ivScore").click();
  ck("score panel shows", !d.getElementById("ivResult").classList.contains("hidden"));
  const weakScore = parseInt(d.getElementById("ivScoreVal").textContent, 10);
  ck("weak answer scores low (≤35)", weakScore <= 35, "got " + weakScore);
  ck("5 sub-score bars rendered", d.querySelectorAll("#ivBars .cat-bar").length === 5);
  ck("STAR checklist rendered", d.getElementById("ivStar").textContent.includes("Situation"));
  ck("feedback bullets rendered (≥3)", d.getElementById("ivFeedback").children.length >= 3);
  ck("model answer available", d.getElementById("ivModel").textContent.length > 40);
  aBox.value = IVANS.strong;
  aBox.dispatchEvent(new window.Event("input", { bubbles: true }));
  d.getElementById("ivScore").click();
  const strongScore = parseInt(d.getElementById("ivScoreVal").textContent, 10);
  ck("strong answer scores high (≥75)", strongScore >= 75, "got " + strongScore);
  ck("board badge shows best score", d.querySelector('.ivrow[data-i="1"]').textContent.includes(String(strongScore)),
     d.querySelector('.ivrow[data-i="1"]').textContent.slice(-30));
  const savedIv = JSON.parse(window.localStorage.getItem("tl_iv") || "{}");
  ck("best score persisted (tl_iv)", (savedIv["q-beh-0"] || 0) >= 75, JSON.stringify(savedIv).slice(0, 80));
  ck("history has interview entry",
     JSON.parse(window.localStorage.getItem("tl_hist") || "[]").some(a => a.kind === "interview"));
  d.getElementById("ivNext").click();
  ck("next question navigates", d.getElementById("ivQ").textContent.length > 10);
  window.location.hash = "#dashboard";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  ck("dashboard counts interview practice", parseInt(d.getElementById("dIv").textContent, 10) >= 2,
     d.getElementById("dIv").textContent);
  ck("dashboard shows interview row", d.getElementById("dRows").textContent.includes("Interview"));

  console.log("— dashboard —");
  window.location.hash = "#dashboard";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  ck("analyses counted (3+)", parseInt(d.getElementById("dTotal").textContent, 10) >= 3,
     d.getElementById("dTotal").textContent);
  ck("avg score computed", d.getElementById("dAvg").textContent !== "—");
  ck("recent rows rendered", d.getElementById("dRows").children.length >= 3,
     d.getElementById("dRows").children.length + " rows");

  console.log("— binary paste guard (the user's bug) —");
  const pdfBytes = fs.readFileSync(require("path").join(__dirname, "..", "samples", "sample_resume.pdf"));
  const taGuard = d.getElementById("resumeText");
  taGuard.value = pdfBytes.toString("latin1");   // exactly what pasting raw PDF looks like
  taGuard.dispatchEvent(new window.Event("input", { bubbles: true }));
  ck("binary warning shown", !d.getElementById("binaryWarn").classList.contains("hidden"));
  // NEW behavior (the dead-studio fix): a loaded resume SURVIVES the bad paste —
  // engines stay enabled and the textarea holds the good text, not the garbage.
  ck("engines STAY enabled on binary paste (resume survives)", d.getElementById("btnCheck").disabled === false);
  ck("textarea restored to good resume after bad paste", taGuard.value.includes("Aarav Sharma"));
  ck("guard chip explains", d.getElementById("fileChip").innerHTML.includes("raw file code"));
  d.getElementById("btnSample").click();  // restore
  ck("restored after sample reload", d.getElementById("binaryWarn").classList.contains("hidden"));

  console.log("— pdf-internals paste guard (printable ASCII evades ctrl-char ratio) —");
  taGuard.value = "</Type/Catalog/Pages 2 0 R/Lang(en) /StructTreeRoot 36 0 R/MarkInfo<</Marked true>>/OutputIntents[</Type/OutputIntent/S/GTS_PDFA1>>] /Metadata 181 0 R>>";
  taGuard.dispatchEvent(new window.Event("input", { bubbles: true }));
  ck("pdf-internals flagged", !d.getElementById("binaryWarn").classList.contains("hidden"));
  ck("pdf-specific guidance shown", d.getElementById("fileChip").innerHTML.includes("raw internals of a PDF"));
  ck("engines STAY enabled on pdf-internals (resume survives)", d.getElementById("btnFix").disabled === false);
  ck("chip reassures the resume is still loaded", /still loaded/i.test(d.getElementById("fileChip").textContent));
  d.getElementById("btnSample").click();
  ck("restored after pdf-internals", d.getElementById("binaryWarn").classList.contains("hidden"));

  console.log("— mislabeled file sniff (PDF saved as .txt) —");
  const fakeTxtFile = { name: "resume.txt", arrayBuffer: async () => pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) };
  const sniffed = await window.TLX.extract(fakeTxtFile);
  ck("sniffed as pdf despite .txt name", sniffed.kind === "pdf");
  ck("sniffed pdf extracts words", sniffed.text.split(/\s+/).filter(Boolean).length >= 150);

  console.log("— in-browser PDF/DOCX extraction —");
  const pdfText = await window.TLX.extractPDF(pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength));
  ck("PDF extracted ≥150 words", pdfText.split(/\s+/).filter(Boolean).length >= 150,
     pdfText.split(/\s+/).filter(Boolean).length + " words");
  ck("PDF text is readable (Aarav + SKILLS)", pdfText.includes("Aarav") && /skills/i.test(pdfText));
  const docxBytes = fs.readFileSync(require("path").join(__dirname, "..", "samples", "sample_resume.docx"));
  const docxText = await window.TLX.extractDOCX(docxBytes.buffer.slice(docxBytes.byteOffset, docxBytes.byteOffset + docxBytes.byteLength));
  ck("DOCX extracted ≥150 words", docxText.split(/\s+/).filter(Boolean).length >= 150);
  ck("DOCX text is readable", docxText.includes("Aarav") && docxText.includes("Recieved"));

  console.log("— extraction hardening (user's en-IN garbage bug) —");
  const zlib = require("zlib");
  const mkPdf = ct => {
    const st = zlib.deflateSync(Buffer.from(ct));
    const b = Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n2 0 obj<<>>\nstream\n"), st, Buffer.from("\nendstream\n%%EOF")]);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  };
  const LINES = ["AARAV SHARMA", "Software Engineer", "SUMMARY", "Python developer with 2 years experience",
                 "EXPERIENCE", "Built APIs with Flask", "SKILLS python java react sql git docker"];
  // Word-style tagged PDF: every line wrapped in <</Lang (en-IN)>> marked content
  let tagged = "";
  for (const l of LINES) tagged += `/P <</MCID 0/Lang (en-IN)/Alt (x)>> BDC\nBT /F1 11 Tf 72 720 Td (${l}) Tj ET\nEMC\n`;
  const taggedText = await window.TLX.extractPDF(mkPdf(tagged));
  ck("tagged PDF: real text extracted, NO 'en-IN' leak", !/en-IN/.test(taggedText) && taggedText.includes("AARAV"),
     taggedText.slice(0, 60));
  // WPS/Chrome ActualText-placeholder PDF
  let at = "";
  for (const l of LINES) at += `/Span <</Lang (en-IN)/ActualText (${l})>> BDC\nBT ( ) Tj ET\nEMC\n`;
  const atText = await window.TLX.extractPDF(mkPdf(at));
  ck("ActualText-placeholder PDF falls back to /ActualText", atText.includes("Python developer"),
     atText.slice(0, 60));
  // metadata-spam PDF → polite refusal, not a spam-filled textarea
  let spam = "";
  for (let i = 0; i < 60; i++) spam += "BT (en-IN) Tj ET\n";
  let spamErr = "";
  try { await window.TLX.extractPDF(mkPdf(spam)); } catch (e) { spamErr = e.message; }
  ck("spam PDF → junk guard error, NOT garbage text", /garbage|unusual/i.test(spamErr), spamErr.slice(0, 60));
  // heavy w:lang DOCX → attributes never leak
  const langXml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${
    ["AARAV SHARMA Software Engineer","Python developer with 2 years experience in Flask SQL","Built APIs wrote tests deployed Docker","Skills python java javascript react flask sql mysql git docker"]
      .map(t => `<w:p><w:r><w:rPr><w:lang w:val="en-IN"/></w:rPr><w:t>${t}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`;
  const cbuf = zlib.deflateRawSync(Buffer.from(langXml));
  const nameBuf = Buffer.from("word/document.xml");
  const hdr = Buffer.alloc(30); hdr.writeUInt32LE(0x04034b50, 0); hdr.writeUInt16LE(20, 4);
  hdr.writeUInt16LE(8, 8); hdr.writeUInt32LE(0, 14); hdr.writeUInt32LE(cbuf.length, 18);
  hdr.writeUInt32LE(langXml.length, 22); hdr.writeUInt16LE(nameBuf.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 6);
  cen.writeUInt16LE(8, 10); cen.writeUInt32LE(0, 16); cen.writeUInt32LE(cbuf.length, 20);
  cen.writeUInt32LE(langXml.length, 24); cen.writeUInt16LE(18, 28);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(cen.length, 12);
  eocd.writeUInt32LE(hdr.length + nameBuf.length + cbuf.length, 16);
  const langDocx = Buffer.concat([hdr, nameBuf, cbuf, cen, nameBuf, eocd]);
  const langText = await window.TLX.extractDOCX(langDocx.buffer.slice(langDocx.byteOffset, langDocx.byteOffset + langDocx.length));
  ck("w:lang-heavy DOCX: NO 'en-IN' leak", !/en-IN/.test(langText) && langText.includes("AARAV"),
     langText.slice(0, 60));

  console.log("— fixer delta + readable preview —");
  d.getElementById("btnSample").click();
  d.getElementById("btnFix").click();
  const deltaHtml = d.getElementById("fixDelta").innerHTML;
  ck("score delta card shown (78 → higher)", deltaHtml.includes("→") && deltaHtml.includes("/100"),
     deltaHtml.slice(0, 200));
  ck("summary chips shown", d.getElementById("fixSummary").innerHTML.includes("rewrite"));
  ck("regenerated resume rendered with sections", d.getElementById("fixEdit").value.includes("EXPERIENCE"));

  console.log("— sentence heatmap + humanizer —");
  const AI_TEXT = fs.readFileSync(path.join(__dirname, "fixtures", "ai_heavy.txt"), "utf8");
  d.getElementById("resumeText").value = AI_TEXT;
  d.getElementById("resumeText").dispatchEvent(new window.Event("input", { bubbles: true }));
  d.getElementById("btnHeat").click();
  ck("heatmap panel shows", d.getElementById("resHeat").classList.contains("show"));
  const rows = d.querySelectorAll("#heatList > div");
  ck("heatmap: one colored row per sentence (≥8)", rows.length >= 8, "rows=" + rows.length);
  ck("heatmap: red rows exist for AI-heavy text", d.getElementById("heatList").innerHTML.includes("255,107,129"));
  ck("heatmap: cue chips explain the why", /stock LLM phrase|throat-clearing|passive voice/.test(d.getElementById("heatList").textContent));
  ck("heatmap: stats chips (flagged + avg)", d.getElementById("heatStats").textContent.includes("flagged"));
  const firstAvg = parseFloat(d.getElementById("heatAvg").textContent);
  const editVal = d.getElementById("heatEdit").value;
  ck("humanizer filled editable textarea", d.getElementById("heatEdit").tagName === "TEXTAREA" && editVal.length > 100);
  ck("humanizer dropped at least one filler opener", !editVal.startsWith("In today's fast-paced digital landscape")
     || editVal.length < AI_TEXT.length);
  d.getElementById("heatRescan").click();
  const newAvg = parseFloat(d.getElementById("heatAvg").textContent);
  ck("re-scan loop works (avg updates, msg set)",
     !Number.isNaN(newAvg) && d.getElementById("heatMsg").textContent.length > 0,
     d.getElementById("heatMsg").textContent.slice(0, 60));
  ck("honesty disclaimer visible", d.getElementById("heatNote").textContent.includes("never"));
  d.getElementById("btnSample").click();

  console.log("— cover letter generator —");
  d.getElementById("btnCL").click();
  ck("cl: panel shows", d.getElementById("resCL").classList.contains("show"));
  ck("cl: JD auto-prefilled from Match a Job panel", d.getElementById("clJD").value.includes("Software Engineer"));
  d.getElementById("clCompany").value = "FinEdge";
  d.getElementById("btnCLRun").click();
  const letter1 = d.getElementById("clEdit").value;
  ck("cl: letter generated with sign-off", /Warm regards/.test(letter1));
  ck("cl: tailored to JD + company override (no invented employer)",
     letter1.includes("Software Engineer position at FinEdge"), letter1.slice(0, 300));
  ck("cl: REAL resume fact pulled in (82% / 35%)", letter1.includes("82%") && letter1.includes("35%"));
  ck("cl: meta chip says tailored", d.getElementById("clMetaChip").textContent.includes("tailored"));
  ck("cl: stats chips (words + facts)", d.getElementById("clStats").textContent.includes("real facts"));
  ck("cl: fill-checklist rows exist w/ bracket + guidance",
     d.querySelectorAll("#clChecklist > div").length >= 1 && d.getElementById("clChecklist").textContent.includes("[Date]"));
  ck("cl: honesty note visible", d.getElementById("clNote").textContent.includes("nothing invented"));
  d.getElementById("clAgain").click();
  ck("cl: tweak inputs toggles back", !d.getElementById("clInputWrap").classList.contains("hidden"));
  d.getElementById("clJD").value = ""; d.getElementById("clCompany").value = "";
  d.getElementById("btnCLRun").click();
  const letter2 = d.getElementById("clEdit").value;
  ck("cl: resume-only → [Company] bracket + not-tailored chip",
     letter2.includes("[Company]") && d.getElementById("clMetaChip").textContent.includes("general"));
  ck("cl: checklist explains [Company] honestly", d.getElementById("clChecklist").textContent.includes("real company name"));
  ck("cl: two runs ≠ same letter (JD actually changes content)", letter1 !== letter2);

  console.log("— ats templates —");
  d.getElementById("btnATS").click();
  ck("ats: panel shows", d.getElementById("resATS").classList.contains("show"));
  ck("ats: 4 template cards rendered", d.querySelectorAll(".ats-card").length === 4);
  d.querySelector('[data-tid="fresher"]').click();
  d.getElementById("btnATSRun").click();
  const fresherRend = d.getElementById("atsEdit").value;
  const iEdu = fresherRend.indexOf("\nEducation\n"), iExp = fresherRend.indexOf("\nExperience\n");
  ck("ats: fresher render → Education BEFORE Experience", iEdu > -1 && iEdu < iExp, iEdu + " vs " + iExp);
  ck("ats: name + contact on top", fresherRend.startsWith("AARAV SHARMA") && fresherRend.includes("aarav.sharma.demo@gmail.com"));
  ck("ats: self-verification says machine-parseable", d.getElementById("atsVerif").textContent.includes("Verified machine-parseable"));
  ck("ats: section chips listed in verification", d.getElementById("atsVerif").textContent.includes("experience"));
  d.getElementById("atsAgain").click();
  d.querySelector('[data-tid="compact"]').click();
  d.getElementById("btnATSRun").click();
  const cmpRend = d.getElementById("atsEdit").value;
  ck("ats: compact ≠ fresher (templates truly differ)", cmpRend !== fresherRend);
  const skBlock = (cmpRend.split("SKILLS\n")[1] || "\n").split("\n\n")[0];
  ck("ats: compact skills on ONE inline line", !skBlock.replace(/\n+$/, "").includes("\n") && skBlock.includes("python"), skBlock.slice(0, 60));
  const ta2 = d.getElementById("resumeText");
  ta2.value = "Meena Kaur\nmeena@example.com\nSeven years running the front desk at Hotel Grand Ludhiana, handling check-ins, billing complaints and night-audit tallying with zero escalation during festival season.";
  ta2.dispatchEvent(new window.Event("input", { bubbles: true }));
  d.getElementById("btnATSRun").click();
  ck("ats: no-header resume → honest fallback + EXPERIENCE staging + scaffolds",
     d.getElementById("atsNote").textContent.includes("No section headings") &&
     d.getElementById("atsEdit").value.includes("EXPERIENCE") &&
     d.getElementById("atsStats").textContent.includes("scaffolded"));
  d.getElementById("btnSample").click();

  console.log("— experience pack: feature hub · voice messenger · translator —");
  const hubCards = d.querySelectorAll(".hub-card");
  ck("hub: 12 separate feature buttons on home", hubCards.length === 12, "got " + hubCards.length);
  ck("hub: every card has icon + label + hint",
     [...hubCards].every(c => c.querySelector(".hub-icon") && c.querySelector("b") && c.querySelector("small")));
  window.location.hash = "#home";
  d.querySelector('[data-target="btnJD"]').click();   // sample resume loaded → engine should open JD input
  ck("hub card with resume loaded → opens JD panel directly", !d.getElementById("jdInputWrap").classList.contains("hidden"));
  d.querySelector('.hub-card[data-chat]').click();
  ck("hub chat card opens the chat panel", !d.getElementById("chat-panel").classList.contains("hidden"));
  d.getElementById("chat-close").click();

  console.log("— chat (local bot + voice path) —");
  d.getElementById("chat-fab").click();
  ck("chat opens", !d.getElementById("chat-panel").classList.contains("hidden"));
  ck("greeting rendered", d.getElementById("chat-messages").innerHTML.includes("Lens"));
  const input = d.getElementById("chat-input");
  input.value = "Which career field fits me?";
  d.getElementById("chat-send").click();
  ck("typing indicator shows while Lens thinks", !!d.querySelector(".typing-host"));
  await new Promise(r => setTimeout(r, 1400));
  const chatHtml = d.getElementById("chat-messages").innerHTML;
  ck("user msg rendered", chatHtml.includes("Which career field fits me?"));
  ck("bot replied contextually (Software Engineering)", chatHtml.includes("Software Engineering"),
     chatHtml.slice(-400));
  ck("messenger timestamps on bubbles", !!d.querySelector("#chat-messages .msg .msg-time"));
  const tts = d.getElementById("chat-tts");
  tts.click();
  ck("TTS toggle flips", !tts.classList.contains("on"));
  tts.click();  // restore

  console.log("— translator (EN/हिंदी/ਪੰਜਾਬੀ) —");
  const langSel = d.getElementById("langSelect");
  ck("language switcher present with 3 languages", !!langSel && langSel.options.length === 3);
  const navHome = d.querySelector('[data-i18n="nav.home"]');
  ck("starts in English", navHome.textContent.trim() === "Home");
  langSel.value = "hi"; langSel.dispatchEvent(new window.Event("change", { bubbles: true }));
  ck("hindi applied to menus + tool buttons",
     navHome.textContent.trim() === "होम" && d.querySelector('[data-i18n="tb.check.b"]').textContent.includes("क्वालिटी"),
     navHome.textContent.trim());
  ck("studio hero translated", d.querySelector('[data-i18n="studio.title"]').textContent.includes("सारे इंजन"));
  langSel.value = "pa"; langSel.dispatchEvent(new window.Event("change", { bubbles: true }));
  ck("punjabi applied", navHome.textContent.trim() === "ਹੋਮ");
  langSel.value = "en"; langSel.dispatchEvent(new window.Event("change", { bubbles: true }));
  ck("back to English restores originals EXACTLY", navHome.textContent.trim() === "Home"
     && d.querySelector('[data-i18n="tb.check.b"]').textContent.trim() === "Quality Check");

  console.log("— chatbot brain v2 (user's 'same reply' bug) —");
  const bot = window.ENG.bot;
  const ctx2 = { name: "Demo User", last_score: 78, top_field: "Software Engineering" };
  const cases = [
    ["hi", /career copilot/],
    ["this resume is good?", /78\/100/],                       // word-boundary: 'this' ≠ greeting
    ["translate this into natural english", /Fixer/],          // the user's exact paste case
    ["roadmap for data science", /Data Science & AI/],
    ["roadmap for cybersecurity", /Cybersecurity/],
    ["is python good for jobs?", /Data Science & AI|Software Engineering/],
    ["video deepfake kaise check kare", /Media Lab/],           // renamed tool, reply follows
    ["salary kitni mangni chahiye", /number first/i],
    ["what can you do", /Quality Check/],
    ["what about kubernetes stuff", /kubernetes/i],
    ["what about gardening career", /gardening/i],
    // brain v2.1 (round 2 'same answer' complaint)
    ["how can i get a job in google", /DSA|product-company/],
    ["which course is best after 12th", /stream|Computer Science/],
    ["my name is rahul", /Rahul/],
    ["how to earn money online", /freelanc|stipend/],
    ["tell me a joke", /interviewer|developer|resume/i],
    ["government job kaise milegi", /UPSC|SSC/],
  ];
  const seen = new Set();
  for (const [q, re] of cases) {
    const a = bot.reply(q, ctx2);
    ck(`bot: ${q.slice(0, 36)}… on-topic`, re.test(a), a.slice(0, 80));
    seen.add(a);
  }
  ck("bot: 16 questions → ≥13 distinct answers", seen.size >= 13, "distinct=" + seen.size);
  ck("bot: no old canned fallback anywhere",
     cases.every(([q]) => !bot.reply(q, ctx2).includes("My sharpest skills are")));
  ck("bot: v2.1 fallback is topic-first, 4-variant",
     new Set([bot.reply("what is the best laptop for coding", ctx2),
              bot.reply("what is blockchain", ctx2),
              bot.reply("tell me about quantum computing stocks", ctx2),
              bot.reply("who will win the cricket world cup", ctx2)]).size >= 3);
  ck("bot: greeting NOT fired by 'this machine learning course?'",
     !/career copilot/.test(bot.reply("this machine learning course any good?", ctx2)));

  console.log("— server modal —");
  d.getElementById("btnFullApp").click();
  ck("modal opens", !d.getElementById("serverModal").classList.contains("hidden"));
  ck("modal shows commands", d.getElementById("serverModal").innerHTML.includes("python run.py"));
  d.getElementById("closeServerModal").click();
  ck("modal closes", d.getElementById("serverModal").classList.contains("hidden"));

  console.log("— video tab —");
  window.location.hash = "#video";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  ck("video route shows", !d.querySelector('[data-route="video"]').classList.contains("hidden"));
  ck("dropzone present", !!d.getElementById("vdz"));

  console.log("— video error UX (user's bug: silent failures) —");
  // empty file → persistent error card, not a passing toast
  await window.runVideo(new window.File([], "empty.mp4", { type: "video/mp4" }));
  ck("empty file shows error card", d.getElementById("vidErr").textContent.includes("Empty file"),
     d.getElementById("vidErr").textContent.slice(0, 60));
  ck("error card has fix advice", d.getElementById("vidErr").textContent.includes("H.264"));
  // non-video filename → rejected up front
  await window.runVideo(new window.File([new Uint8Array([1, 2, 3, 4])], "photo.mp3", { type: "audio/mpeg" }));
  ck("non-video file shows error card", d.getElementById("vidErr").textContent.includes("doesn't look like a video"),
     d.getElementById("vidErr").textContent.slice(0, 60));
  // decode failure (stubbed) → persistent card with HEVC guidance
  const origAnalyze = window.ENG.video.analyze;
  window.ENG.video.analyze = async () => { throw new Error("Could not decode the video file."); };
  await window.runVideo(new window.File([new Uint8Array([9, 9, 9, 9, 9])], "hevc-clip.mp4", { type: "video/mp4" }));
  ck("decode failure shows persistent card", d.getElementById("vidErr").textContent.includes("Couldn't read that video"));
  ck("decode card explains HEVC/MP4 conversion", /HEVC|H\.264/.test(d.getElementById("vidErr").textContent));
  ck("progress hidden after failure", !d.getElementById("vprog").classList.contains("show"));
  window.ENG.video.analyze = origAnalyze;

  console.log("— photo support (user's bug: photos rejected) —");
  const acc = d.getElementById("vfileInput").getAttribute("accept") || "";
  ck("file input accepts photos (jpg/png/webp)", /image\/jpeg|\.jpe?g/.test(acc) && /png/.test(acc), acc);
  ck("file input lives OUTSIDE dropzone (dead-input bug)", !d.getElementById("vdz").contains(d.getElementById("vfileInput")));
  ck("dropzone copy says video OR photo", /photo/i.test(d.getElementById("vdz").textContent));
  ck("ENG.video.analyzeImage engine exists", typeof window.ENG.video.analyzeImage === "function");
  // image file routed through the image engine (stub out canvas decode for jsdom)
  d.getElementById("vidErr").innerHTML = "";
  const origAI = window.ENG.video.analyzeImage;
  window.ENG.video.analyzeImage = async (f, prog) => {
    prog && prog(0.5, "Scanning…");
    return { ok: true, media: "image", ai_probability: 71.5, band: "High likelihood of AI generation",
             tone: "danger", confidence: "low (single-image heuristics)",
             stats: { frames_sampled: 1, width: 640, height: 480, faces_detected_pct: 0 },
             signals: [{ name: "Detail evenness", score: 80, value: "cv=0.31", detail: "even texture" },
                       { name: "Noise floor", score: 63, value: "1.0", detail: "over-smooth" }],
             timeline: [{ t: 0, score: 71.5 }], disclaimer: "test" };
  };
  await window.runVideo(new window.File([new Uint8Array([255, 216, 255])], "selfie.jpg", { type: "image/jpeg" }));
  ck("photo scan renders with image stats (no 'frames sampled' video copy)",
     d.getElementById("vidStats").textContent.includes("640×480"),
     d.getElementById("vidStats").textContent.slice(0, 90));
  ck("timeline hidden for single-image scans",
     d.getElementById("vidTimeline").style.display === "none");
  ck("result shown for photo", d.getElementById("vres").classList.contains("show"));
  window.ENG.video.analyzeImage = origAI;
  d.getElementById("vidErr").innerHTML = "";

  console.log("\n" + "=".repeat(40));
  if (fails.length) {
    console.log("❌ " + fails.length + " FAILURES:", fails.join(" | "));
    process.exit(1);
  }
  console.log("🎉 DEMO: ALL FUNCTIONAL TESTS PASSED");
  process.exit(0);
}
