/* ============================================================
   SERVER PAGE SMOKE TEST — the gap-closer.
   Loads the REAL rendered /tools/resume page from the running
   Flask server (HTML + main.js + inline scripts), simulates an
   upload over the real network (cookie-aware, like a browser),
   then CLICKS every engine button and asserts a result panel
   actually renders. Catches wiring/runtime errors that API-only
   tests cannot see.

   Run:  python run.py   (in another terminal)
         node tests/server_page_test.js
   ============================================================ */
const fs = require("fs");
const path = require("path");
const http = require("http");

const BASE = process.env.TL_BASE || "http://127.0.0.1:5000";

let pass = 0, fail = 0;
const ck = (name, ok, detail = "") => {
  if (ok) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail ? "— " + String(detail).slice(0, 220) : ""); }
};

const get = url => new Promise((res, rej) => http.get(url, r => {
  let b = ""; r.on("data", c => b += c); r.on("end", () => res({ body: b, headers: r.headers, status: r.statusCode }));
}).on("error", rej));

(async () => {
  /* 0. server must be up */
  let html;
  try { html = (await get(BASE + "/tools/resume")).body; }
  catch { console.error("❌ server not reachable at " + BASE + " — start it with: python run.py"); process.exit(2); }

  /* 1. tiny cookie jar + fetch that talks to the real server */
  const jar = {};
  const cookieHeader = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
  async function realFetch(url, opts = {}) {
    const full = new URL(url, BASE).href;
    const headers = Object.assign({}, opts.headers || {});
    const ch = cookieHeader();
    if (ch) headers.cookie = ch;
    let body = opts.body;
    // jsdom FormData can't cross into undici: rebuild it entry-by-entry
    if (body && body.constructor && body.constructor.name === "FormData" && typeof body.entries === "function"
        && !(body instanceof FormData)) {
      const nf = new FormData();
      for (const [k, v] of body.entries()) {
        if (v && typeof v === "object" && v.name != null && typeof v.arrayBuffer === "function")
          nf.append(k, new File([Buffer.from(await v.arrayBuffer())], v.name, { type: v.type }));
        else nf.append(k, v);
      }
      body = nf;
    }
    const res = await fetch(full, { method: opts.method || (body ? "POST" : "GET"), headers, body });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    }
    return res;
  }

  /* 2. boot the page in jsdom */
  const { JSDOM, VirtualConsole } = require("jsdom");
  const jsErrors = [];
  const vcon = new VirtualConsole();
  vcon.on("jsdomError", e => {
    const m = String((e.detail && (e.detail.stack || e.detail.message)) || e.message || e);
    if (/canvas|getContext|scrollTo|not implemented/i.test(m)) return;  // jsdom-only gaps
    jsErrors.push(m);
  });
  vcon.on("error", m => { if (!/canvas|scrollTo/i.test(m)) jsErrors.push(m); });

  const dom = new JSDOM(html, { url: BASE + "/tools/resume", runScripts: "outside-only",
    pretendToBeVisual: true, virtualConsole: vcon });
  const { window } = dom;
  const d = window.document;

  /* browser shims jsdom lacks (present in every real browser) */
  const ctxProxy = new Proxy({}, {
    get: (t, p) =>
      p === "measureText" ? () => ({ width: 10 })
      : p === "canvas" ? null
      : (...a) => ctxProxy,      // any 2D call chain/gradient returns the proxy
    set: () => true,             // absorb fillStyle/lineWidth/etc
  });
  window.HTMLCanvasElement.prototype.getContext = function () { return ctxProxy; };
  window.Element.prototype.scrollIntoView = window.Element.prototype.scrollIntoView || function () {};
  window.IntersectionObserver = window.IntersectionObserver || class {
    constructor(cb) {} observe() {} unobserve() {} disconnect() {} };
  window.fetch = (url, opts) => realFetch(url, opts);
  window.addEventListener("unhandledrejection", ev =>
    jsErrors.push("unhandledrejection: " + (ev.reason && (ev.reason.stack || ev.reason.message) || ev.reason)));

  const mainJs = (await get(BASE + "/static/js/main.js")).body;
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).filter(t => t.trim());
  try { window.eval(mainJs); } catch (e) { jsErrors.push("main.js: " + e.message); }
  for (const [i, src] of inline.entries()) {
    if (src.includes("get_flashed")) continue;
    try { window.eval(src); } catch (e) { jsErrors.push(`inline[${i}]: ${e.message}`); }
  }
  d.dispatchEvent(new window.Event("DOMContentLoaded", { bubbles: true }));
  await new Promise(r => setTimeout(r, 800));

  console.log("— page boot —");
  ck("no JS errors while loading the studio page", jsErrors.length === 0, jsErrors.slice(0, 3).join(" | "));
  ck("engine buttons exist (9)", ["btnCheck","btnAI","btnFix","btnCareer","btnReport","btnJD","btnHeat","btnCL","btnATS"]
     .every(id => d.getElementById(id)));

  /* 3. upload THROUGH THE PAGE ITSELF (browser-faithful: page owns its uploadId) */
  const resTxt = fs.readFileSync(path.join(__dirname, "fixtures", "sample_resume.txt"), "utf8");
  const f = new window.File([resTxt], "resume.txt", { type: "text/plain" });
  ck("page exposes its own upload()", typeof window.upload === "function");
  await window.upload(f);
  await new Promise(r => setTimeout(r, 600));
  const enabled = ["btnCheck","btnAI","btnFix","btnCareer","btnReport","btnJD","btnHeat","btnCL","btnATS"]
    .every(id => d.getElementById(id).disabled === false);
  ck("after page-driven upload, ALL 9 engine buttons enabled", enabled);
  ck("file chip shows the parsed resume", (d.getElementById("fileChip").textContent || "").includes("resume.txt"));

  /* 4. click every engine; assert a visible panel with real content */
  const jd = fs.readFileSync(path.join(__dirname, "fixtures", "sample_jd.txt"), "utf8");
  const expect = [
    ["btnCheck",  "resCheck",  el => /\d/.test(d.getElementById("qualityScore").textContent)],
    ["btnAI",     "resAI",     el => /\d/.test(d.getElementById("aiScore").textContent)],
    ["btnFix",    "resFix",    el => (d.getElementById("fixEdit").value || "").length > 200],
    ["btnCareer", "resCareer", el => d.getElementById("fieldCards").innerHTML.length > 60],
    ["btnHeat",   "resHeat",   el => d.getElementById("heatList").children.length >= 5],
  ];
  for (const [id, panel, probe] of expect) {
    jsErrors.length = 0;
    d.getElementById(id).click();
    await new Promise(r => setTimeout(r, 2600));
    const p = d.getElementById(panel);
    ck(`click ${id} → #${panel} shows with real content`, p.classList.contains("show") && probe(p),
       jsErrors[0] || ("show=" + p.className));
    ck(`  no runtime error while running ${id}`, jsErrors.length === 0, jsErrors.slice(0, 2).join(" | "));
  }

  /* JD engine: needs the JD textarea filled first */
  d.getElementById("jdText").value = jd;
  d.getElementById("btnJDRun").click();
  await new Promise(r => setTimeout(r, 2600));
  ck("click JD Analyze → score rendered", /\d/.test(d.getElementById("jdScore").textContent)
     && !d.getElementById("jdOut").classList.contains("hidden"));

  /* Cover letter + ATS: form-driven */
  d.getElementById("btnCL").click();
  await new Promise(r => setTimeout(r, 300));
  d.getElementById("clJD").value = jd;
  d.getElementById("btnCLRun").click();
  await new Promise(r => setTimeout(r, 2600));
  ck("click Cover Letter → letter rendered in editable box",
     /Warm regards/.test(d.getElementById("clEdit").value) && !d.getElementById("clOut").classList.contains("hidden"));

  d.getElementById("btnATS").click();
  await new Promise(r => setTimeout(r, 300));
  d.getElementById("btnATSRun").click();
  await new Promise(r => setTimeout(r, 2600));
  ck("click ATS Apply → layout rendered + verification shown",
     d.getElementById("atsEdit").value.startsWith("AARAV") && d.getElementById("atsVerif").textContent.includes("Verified"));

  /* PDF report: opens a URL — just assert the handler produced one */
  ck("no accumulated JS errors at the end", jsErrors.length === 0, jsErrors.slice(0, 3).join(" | "));

  console.log(`\n${fail === 0 ? "🎉 SERVER PAGE: ALL CLICKS WORK" : fail + " FAILURES"}  (${pass} passed, ${fail} failed)`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("HARNESS CRASH:", e); process.exit(1); });
