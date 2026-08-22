/* UI upload-flow test — reproduces the reported incident end-to-end:
   "PDF uploaded OK, but then none of the functions work".

   Drives the REAL preview.html in jsdom through the REAL file input's change
   handler (not a shortcut), with a real subset-font PDF fixture, then clicks
   EVERY engine button and asserts output — then re-enacts the raw-paste trap:
   pasting PDF source code over a loaded resume must NOT kill the studio
   (the UX fix: keep the good resume + keep engines alive).

   Run:  cd tests && npm install jsdom && node ui_upload_test.js
*/
"use strict";
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync(path.join(__dirname, "..", "preview.html"), "utf8");
let pass = 0; const fails = [];
const ck = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ✅ " + name); }
  else { fails.push(name); console.log("  ❌ " + name + " — " + (extra || "")); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const dom = new JSDOM(html, {
  url: "http://demo.local/", runScripts: "dangerously", resources: "usable",
  pretendToBeVisual: true,
  beforeParse(w) {
    try {
      const sw = require("stream/web");
      if (!w.DecompressionStream && sw.DecompressionStream) w.DecompressionStream = sw.DecompressionStream;
      if (!w.ReadableStream && sw.ReadableStream) w.ReadableStream = sw.ReadableStream;
    } catch (e) {}
  },
});
const { window } = dom;
window.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; }
  observe(el) { this.cb([{ isIntersecting: true, target: el }], this); }
  unobserve() {} disconnect() {}
};
window.Element.prototype.scrollIntoView = () => {};
window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
  get: (t, k) => (k === "createLinearGradient" || k === "createConicGradient")
    ? () => ({ addColorStop: () => {} }) : (typeof k === "string" ? () => {} : undefined),
});
window.URL.createObjectURL = () => "blob:demo";
window.URL.revokeObjectURL = () => {};
window.requestAnimationFrame = cb => setTimeout(cb, 0);

const ENGINE_IDS = ["btnCheck", "btnAI", "btnFix", "btnCareer", "btnJD", "btnHeat", "btnCL", "btnATS"];

function paste(d, text) {
  const ta = d.getElementById("resumeText");
  ta.value = text;
  ta.dispatchEvent(new window.Event("input", { bubbles: true }));
}
function uploadFile(d, absPath) {
  const buf = fs.readFileSync(absPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const f = new window.File([ab], path.basename(absPath), { type: "application/pdf" });
  if (!f.arrayBuffer) f.arrayBuffer = async () => ab;   // older jsdom File
  const input = d.getElementById("txtInput");
  Object.defineProperty(input, "files", { value: [f], configurable: true });
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
}

window.addEventListener("load", () => setTimeout(run, 300));

async function run() {
  const d = window.document;
  console.log("\n§0 cold state: raw-paste on an empty studio must hard-lock");
  window.location.hash = "#studio";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  paste(d, "%PDF-1.7\n3 0 obj<</Type/Catalog/Pages 2 0 R>>\nstream<binary junk follows>");
  ck("binary banner shows", !d.getElementById("binaryWarn").classList.contains("hidden"));
  ck("engines hard-locked with nothing loaded", ENGINE_IDS.every(id => d.getElementById(id).disabled));

  console.log("\n§1 THE INCIDENT FLOW — upload a real subset-font PDF via the file picker");
  uploadFile(d, path.join(__dirname, "fixtures", "subset_hex.pdf"));
  await sleep(1200);   // real async extraction (a85+flate+cmap)
  ck("textarea filled with EXTRACTED text (not code)", /AYUSH SHARMA/.test(d.getElementById("resumeText").value),
     d.getElementById("resumeText").value.slice(0, 60));
  ck("file chip says auto-extracted", /auto-extracted/i.test(d.getElementById("fileChip").textContent));
  ck("binary banner hidden after good extract", d.getElementById("binaryWarn").classList.contains("hidden"));
  ck("all 8 engines unlocked", ENGINE_IDS.every(id => !d.getElementById(id).disabled));

  console.log("\n§2 click EVERY engine against the uploaded PDF");
  d.getElementById("btnCheck").click();
  ck("Quality Check → score panel", d.getElementById("resCheck").classList.contains("show") &&
     /^\d+$/.test(d.getElementById("qualityScore").textContent));
  d.getElementById("btnAI").click();
  ck("AI Detector → panel with reasoning", d.getElementById("resAI").classList.contains("show") &&
     d.getElementById("resAI").textContent.length > 200);
  d.getElementById("btnFix").click();
  ck("Auto-Regenerate → panel + editable text", d.getElementById("resFix").classList.contains("show") &&
     d.getElementById("fixEdit").value.length > 100);
  d.getElementById("btnCareer").click();
  ck("Careers & Jobs → panel", d.getElementById("resCareer").classList.contains("show"));
  d.getElementById("btnJD").click();
  ck("Match a Job → JD input shown", !d.getElementById("resJD").classList.contains("hidden"));
  d.getElementById("btnJDSample").click();
  d.getElementById("btnJDRun").click();
  ck("JD Analyze → score rendered", !d.getElementById("jdOut").classList.contains("hidden") &&
     /^\d+$/.test(d.getElementById("jdScore").textContent));
  d.getElementById("btnHeat").click();
  ck("Heatmap → panel", d.getElementById("resHeat").classList.contains("show"));
  d.getElementById("btnCL").click();
  ck("Cover Letter → panel", d.getElementById("resCL").classList.contains("show"));
  d.getElementById("btnCLRun").click();
  ck("CL generate → letter written", d.getElementById("clEdit").value.length > 200);
  d.getElementById("btnATS").click();
  ck("ATS Templates → 4 cards", d.getElementById("resATS").classList.contains("show") &&
     d.querySelectorAll(".ats-card").length === 4);
  d.querySelector('[data-tid="classic"]').click();
  d.getElementById("btnATSRun").click();
  ck("ATS apply → render + verification", d.getElementById("atsEdit").value.length > 100 &&
     d.getElementById("atsVerif").textContent.includes("Verified machine-parseable"));

  console.log("\n§3 THE TRAP — paste raw file code OVER the loaded resume (must NOT kill studio)");
  paste(d, "%PDF-1.7\n4 0 obj<</Type/Catalog>>streamrawcode");
  ck("binary banner shows again", !d.getElementById("binaryWarn").classList.contains("hidden"));
  ck("chip says earlier resume is still loaded", /still loaded/i.test(d.getElementById("fileChip").textContent));
  ck("engines STILL enabled (the fix)", ENGINE_IDS.every(id => !d.getElementById(id).disabled));
  ck("textarea restored to the good resume", /AYUSH SHARMA/.test(d.getElementById("resumeText").value));
  d.getElementById("btnCheck").click();
  ck("engine still runs after the trap", d.getElementById("resCheck").classList.contains("show") &&
     /^\d+$/.test(d.getElementById("qualityScore").textContent));

  console.log("\n§4 recovery — plain text paste re-guards correctly");
  paste(d, "Meena Kaur, front desk manager in Ludhiana with seven years experience in hotels, billing and audits.");
  ck("banner hidden for real text", d.getElementById("binaryWarn").classList.contains("hidden"));
  ck("engines enabled for real text", ENGINE_IDS.every(id => !d.getElementById(id).disabled));

  console.log("\n§5 support surfaces (chatbot + translator + sample) after the flows");
  d.getElementById("btnSample").click();
  ck("sample loads after everything", d.getElementById("resumeText").value.includes("Aarav Sharma") &&
     !d.getElementById("btnCheck").disabled);
  const fab = d.getElementById("chat-fab");
  if (fab) fab.click();
  const chatInp = d.getElementById("chat-input");
  ck("chat input available", !!chatInp);
  if (chatInp) {
    chatInp.value = "what is my resume score?";
    (d.getElementById("chat-send") || d.querySelector("#chat-panel button[type=submit]")).click();
    await sleep(400);
  }
  const sel = d.getElementById("langSelect");
  ck("translator dropdown exists with 3 languages", !!sel && sel.options.length === 3);

  console.log(`\n${"=".repeat(56)}\nUI UPLOAD FLOW: ${pass} passed, ${fails.length} failed\n${"=".repeat(56)}`);
  process.exit(fails.length ? 1 : 0);
}
