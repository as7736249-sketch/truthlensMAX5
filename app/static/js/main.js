/* ============================================================
   TruthLens AI — Frontend Engine
   particles · charts · chat + voice messenger · UI utilities
   ============================================================ */
"use strict";
const TL = {};
window.TL = TL;
const rAF = window.requestAnimationFrame || (cb => setTimeout(cb, 16));

/* ------------------------------------------------ api helper */
TL.api = async function (url, opts = {}) {
  const res = await fetch(url, {
    headers: opts.body instanceof FormData ? {} : { "Content-Type": "application/json" },
    ...opts,
  });
  const data = await res.json().catch(() => ({ ok: false, error: "Bad server response" }));
  if (!res.ok) {
    if (res.status === 413) data.error = "That file is too large — this server accepts up to 256 MB. Trim/compress the video first.";
    else if (!data.error || data.error === "Bad server response") data.error = `Request failed (${res.status})`;
    data.ok = false;
  }
  return data;
};

/* --------------------------------------------------- toasts */
TL.toast = function (msg, type = "info", ms = 3800) {
  let host = document.getElementById("toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "toasts";
    document.body.appendChild(host);
  }
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .4s"; }, ms - 400);
  setTimeout(() => el.remove(), ms);
};

/* ------------------------------------- constellation canvas */
(function particles() {
  const c = document.getElementById("bg-canvas");
  if (!c) return;
  let ctx;
  try { ctx = c.getContext("2d"); } catch { ctx = null; }
  if (!ctx) return;  // canvas unavailable → skip decoration, never break the page
  let W, H, pts = [];
  const mouse = { x: -9999, y: -9999 };

  function resize() {
    W = c.width = innerWidth; H = c.height = innerHeight;
    const n = Math.min(130, Math.floor(W * H / 14000));
    pts = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      vx: (Math.random() - .5) * .35, vy: (Math.random() - .5) * .35,
      r: Math.random() * 1.8 + .4,
      hue: Math.random() < .5 ? "34,224,255" : (Math.random() < .5 ? "157,123,255" : "255,110,199"),
    }));
  }
  addEventListener("resize", resize); resize();
  addEventListener("mousemove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });

  (function tick() {
    ctx.clearRect(0, 0, W, H);
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > W) p.vx *= -1;
      if (p.y < 0 || p.y > H) p.vy *= -1;
      const dm = Math.hypot(p.x - mouse.x, p.y - mouse.y);
      if (dm < 130) { p.x += (p.x - mouse.x) / dm * .6; p.y += (p.y - mouse.y) / dm * .6; }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, 7);
      ctx.fillStyle = `rgba(${p.hue},.75)`;
      ctx.fill();
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
        if (d < 120) {
          ctx.strokeStyle = `rgba(120,150,220,${(1 - d / 120) * .14})`;
          ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[j].x, pts[j].y); ctx.stroke();
        }
      }
    }
    rAF(tick);
  })();
})();

/* ------------------------------------------ reveal on scroll */
(function reveal() {
  if (!("IntersectionObserver" in window)) {
    document.querySelectorAll(".reveal").forEach(el => el.classList.add("in"));
    return;
  }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }), { threshold: .12 });
  document.querySelectorAll(".reveal").forEach(el => io.observe(el));
})();

/* ------------------------------------------------ counters */
(function counters() {
  const els = document.querySelectorAll("[data-count]");
  if (!("IntersectionObserver" in window)) {
    els.forEach(el => { el.textContent = el.dataset.count + (el.dataset.suffix || ""); });
    return;
  }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const el = e.target, target = parseFloat(el.dataset.count), dec = el.dataset.dec ? 1 : 0;
    const t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / 1600);
      el.textContent = (target * (1 - Math.pow(1 - k, 3))).toFixed(dec) + (el.dataset.suffix || "");
      if (k < 1) rAF(step);
    })(t0);
    io.unobserve(el);
  }), { threshold: .5 });
  els.forEach(el => io.observe(el));
})();

/* -------------------------------------------- nav hamburger */
(function () {
  const burger = document.querySelector(".hamburger");
  const links = document.querySelector(".nav-links");
  if (burger) burger.addEventListener("click", () => links.classList.toggle("open"));
})();

/* ===========================================================
   CHARTS (custom canvas — no CDN needed)
   =========================================================== */
function hiDpi(canvas) {
  const dpr = devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  const w = r.width || canvas.parentElement.clientWidth || 600;
  const h = parseInt(canvas.dataset.height || canvas.getAttribute("height") || 260);
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.height = h + "px";
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  return { ctx, w, h };
}

TL.lineChart = function (canvas, labels, seriesList) {
  const { ctx, w, h } = hiDpi(canvas);
  const P = { t: 26, r: 16, b: 30, l: 42 };
  const all = seriesList.flatMap(s => s.data.filter(v => v != null));
  if (!all.length) return;
  const max = Math.max(100, ...all) * 1.08;
  const xs = i => P.l + (w - P.l - P.r) * (labels.length === 1 ? .5 : i / (labels.length - 1));
  const ys = v => h - P.b - (h - P.t - P.b) * (v / max);
  ctx.font = "11px Inter, sans-serif";

  for (let g = 0; g <= 4; g++) {
    const y = P.t + (h - P.t - P.b) * g / 4;
    ctx.strokeStyle = "rgba(148,163,216,.10)";
    ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(w - P.r, y); ctx.stroke();
    ctx.fillStyle = "rgba(139,150,181,.8)";
    ctx.fillText(Math.round(max * (1 - g / 4)), 6, y + 4);
  }
  labels.forEach((l, i) => {
    if (labels.length > 8 && i % 2) return;
    ctx.fillStyle = "rgba(139,150,181,.8)";
    ctx.textAlign = "center";
    ctx.fillText(l, xs(i), h - 10);
    ctx.textAlign = "left";
  });

  const t0 = performance.now();
  (function draw(t) {
    const prog = Math.min(1, (t - t0) / 1100), ease = 1 - Math.pow(1 - prog, 3);
    ctx.clearRect(P.l, P.t - 10, w - P.l - P.r, h - P.t - P.b + 10);
    for (let g = 0; g <= 4; g++) {
      const y = P.t + (h - P.t - P.b) * g / 4;
      ctx.strokeStyle = "rgba(148,163,216,.10)";
      ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(w - P.r, y); ctx.stroke();
      ctx.fillStyle = "rgba(139,150,181,.8)";
      ctx.fillText(Math.round(max * (1 - g / 4)), 6, y + 4);
    }
    labels.forEach((l, i) => {
      if (labels.length > 8 && i % 2) return;
      ctx.fillStyle = "rgba(139,150,181,.8)"; ctx.textAlign = "center";
      ctx.fillText(l, xs(i), h - 10); ctx.textAlign = "left";
    });
    for (const s of seriesList) {
      const pts = s.data.map((v, i) => v == null ? null : [xs(i), ys(v)]).filter(Boolean);
      if (!pts.length) continue;
      ctx.save();
      ctx.beginPath(); ctx.rect(P.l, 0, (w - P.l - P.r) * ease, h); ctx.clip();
      if (s.fill) {
        const grad = ctx.createLinearGradient(0, P.t, 0, h - P.b);
        grad.addColorStop(0, s.color + "55"); grad.addColorStop(1, s.color + "00");
        ctx.beginPath();
        pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        ctx.lineTo(pts[pts.length - 1][0], h - P.b); ctx.lineTo(pts[0][0], h - P.b);
        ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
      }
      ctx.beginPath();
      pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.strokeStyle = s.color; ctx.lineWidth = 2.4; ctx.lineJoin = "round"; ctx.stroke();
      ctx.restore();
      pts.forEach(([x, y], i) => {
        if (i / pts.length > ease) return;
        ctx.beginPath(); ctx.arc(x, y, 4, 0, 7);
        ctx.fillStyle = "#0a0f22"; ctx.fill();
        ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.stroke();
      });
    }
    if (prog < 1) rAF(draw);
  })(t0);
};

TL.radarChart = function (canvas, labels, values) {
  const { ctx, w, h } = hiDpi(canvas);
  const cx = w / 2, cy = h / 2 + 6, R = Math.min(w, h) / 2 - 44;
  const n = labels.length;
  if (!n) return;
  const ang = i => -Math.PI / 2 + i * 2 * Math.PI / n;
  const t0 = performance.now();
  (function draw(t) {
    const prog = Math.min(1, (t - t0) / 900), ease = 1 - Math.pow(1 - prog, 3);
    ctx.clearRect(0, 0, w, h);
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = ang(i % n), r = R * ring / 4;
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = "rgba(148,163,216,.13)"; ctx.stroke();
    }
    for (let i = 0; i < n; i++) {
      const a = ang(i);
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a));
      ctx.strokeStyle = "rgba(148,163,216,.10)"; ctx.stroke();
      const words = labels[i].split(" ");
      let lx = cx + (R + 16) * Math.cos(a), ly = cy + (R + 16) * Math.sin(a);
      ctx.fillStyle = "rgba(200,210,235,.9)"; ctx.font = "11px Inter, sans-serif";
      ctx.textAlign = Math.abs(Math.cos(a)) < .3 ? "center" : (Math.cos(a) > 0 ? "left" : "right");
      words.forEach((word, wi) => ctx.fillText(word, lx, ly + wi * 12 - (words.length - 1) * 5));
      ctx.textAlign = "left";
    }
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = ang(i % n), v = (values[i % n] / 100) * ease;
      const x = cx + R * v * Math.cos(a), y = cy + R * v * Math.sin(a);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(34,224,255,.18)"; ctx.fill();
    ctx.strokeStyle = "#22e0ff"; ctx.lineWidth = 2; ctx.stroke();
    for (let i = 0; i < n; i++) {
      const a = ang(i), v = (values[i] / 100) * ease;
      const x = cx + R * v * Math.cos(a), y = cy + R * v * Math.sin(a);
      ctx.beginPath(); ctx.arc(x, y, 4, 0, 7);
      ctx.fillStyle = "#9d7bff"; ctx.fill();
    }
    if (prog < 1) rAF(draw);
  })(t0);
};

TL.gauge = function (canvas, value, opts = {}) {
  const { ctx, w, h } = hiDpi(canvas);
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 10;
  const color = opts.color || (value >= 75 ? "#ff6b81" : value >= 45 ? "#ffc86b" : "#7bf1a8");
  if (opts.invert) { /* for quality scores: high = good */ }
  const t0 = performance.now();
  (function draw(t) {
    const prog = Math.min(1, (t - t0) / 1200), ease = 1 - Math.pow(1 - prog, 3);
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7);
    ctx.strokeStyle = "rgba(148,163,216,.12)"; ctx.lineWidth = 13; ctx.stroke();
    const grad = ctx.createConicGradient ? (() => {
      const g = ctx.createConicGradient(-Math.PI / 2, cx, cy);
      g.addColorStop(0, color); g.addColorStop(Math.max(.02, value / 100), color + "55");
      g.addColorStop(Math.max(.021, value / 100), "rgba(148,163,216,.12)"); g.addColorStop(1, "rgba(148,163,216,.12)");
      return g;
    })() : color;
    ctx.beginPath();
    if (ctx.createConicGradient) { ctx.arc(cx, cy, R, 0, 7); ctx.strokeStyle = grad; }
    else { ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + value / 100 * ease * 2 * Math.PI); ctx.strokeStyle = color; }
    ctx.lineWidth = 13; ctx.lineCap = "round"; ctx.stroke();
    if (ctx.createConicGradient) {  // overlay for animated sweep
      ctx.beginPath();
      ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (value / 100) * ease * 2 * Math.PI);
      ctx.strokeStyle = color; ctx.globalAlpha = .9; ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (prog < 1) rAF(draw);
  })(t0);
};

TL.sparkline = function (canvas, points, opts = {}) {
  const { ctx, w, h } = hiDpi(canvas);
  if (!points.length) return;
  const max = Math.max(...points, 1), min = Math.min(...points, 0);
  const xs = i => 4 + (w - 8) * (points.length === 1 ? .5 : i / (points.length - 1));
  const ys = v => h - 14 - (h - 26) * ((v - min) / Math.max(max - min, 1e-6));
  ctx.beginPath();
  points.forEach((v, i) => i ? ctx.lineTo(xs(i), ys(v)) : ctx.moveTo(xs(i), ys(v)));
  ctx.strokeStyle = opts.color || "#22e0ff"; ctx.lineWidth = 2; ctx.stroke();
  points.forEach((v, i) => {
    ctx.beginPath(); ctx.arc(xs(i), ys(v), 2.6, 0, 7);
    ctx.fillStyle = opts.color || "#22e0ff"; ctx.fill();
  });
};

/* ===========================================================
   CHAT WIDGET + VOICE MESSENGER
   =========================================================== */
(function chatWidget() {
  const fab = document.getElementById("chat-fab");
  const panel = document.getElementById("chat-panel");
  if (!fab || !panel) return;
  const msgs = document.getElementById("chat-messages");
  const input = document.getElementById("chat-input");
  const sendBtn = document.getElementById("chat-send");
  const micBtn = document.getElementById("chat-mic");
  const ttsBtn = document.getElementById("chat-tts");
  const closeBtn = document.getElementById("chat-close");
  const wave = document.getElementById("voice-wave");
  const avatar = panel.querySelector(".chat-avatar");

  let ttsOn = true, raised = false;

  /* -------- open / close */
  fab.addEventListener("click", () => {
    panel.classList.toggle("hidden");
    if (!panel.classList.contains("hidden") && !raised) {
      raised = true;
      loadHistory();
      input.focus();
    }
  });
  closeBtn.addEventListener("click", () => panel.classList.add("hidden"));

  function addMsg(text, who, opts = {}) {
    const el = document.createElement("div");
    el.className = `msg ${who}` + (opts.voice ? " voice-tag" : "");
    el.innerHTML = fmt(text);
    if (who !== "status" && !opts.noTime) {
      const t = document.createElement("span");
      t.className = "msg-time";
      t.textContent = new Date(opts.at || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      el.appendChild(t);
    }
    msgs.appendChild(el);
    msgs.scrollTop = msgs.scrollHeight;
    return el;
  }
  const fmt = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\n/g, "<br>");

  function typing(on) {
    let t = msgs.querySelector(".typing-host");
    if (on && !t) {
      t = document.createElement("div");
      t.className = "msg bot typing-host";
      t.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
      msgs.appendChild(t);
      msgs.scrollTop = msgs.scrollHeight;
    } else if (!on && t) t.remove();
  }

  /* local (serverless) mode: demo/preview pages define TL_LOCAL_BOT.
     Resolved lazily — the host page may register it after this script runs. */
  const isLocal = () => typeof window.TL_LOCAL_BOT === "function";
  const localStore = {
    read() { try { return JSON.parse(localStorage.getItem("tl_chat") || "[]"); } catch { return []; } },
    push(role, content) {
      try {
        const c = localStore.read();
        c.push({ role, content, at: Date.now() });
        localStorage.setItem("tl_chat", JSON.stringify(c.slice(-40)));
      } catch { /* storage unavailable */ }
    },
  };

  async function loadHistory() {
    if (isLocal()) {
      const msg = localStore.read();
      if (msg.length) msg.forEach(m => addMsg(m.content, m.role === "user" ? "user" : "bot", { at: m.at }));
      else addMsg("Hey! I'm **Lens**, your AI career copilot. Ask me to improve your resume, pick a career field, or prep for interviews. Tap the 🎙 to talk to me.", "bot");
      return;
    }
    try {
      const data = await TL.api("/api/chat/history");
      if (data.messages && data.messages.length) {
        data.messages.forEach(m => addMsg(m.content, m.role === "user" ? "user" : "bot", { at: m.at }));
      } else {
        addMsg("Hey! I'm **Lens**, your AI career copilot. Ask me to improve your resume, pick a career field, or prep for interviews. Tap the 🎙 to talk to me.", "bot");
      }
    } catch { addMsg("Hey! I'm **Lens** — how can I help?", "bot"); }
  }

  /* -------- send */
  async function send(text, viaVoice = false) {
    text = (text || input.value).trim();
    if (!text) return;
    input.value = "";
    addMsg(text, "user", { voice: viaVoice });
    typing(true);
    if (isLocal()) {
      setTimeout(() => {
        typing(false);
        const reply = window.TL_LOCAL_BOT(text);
        addMsg(reply, "bot");
        localStore.push("user", text);
        localStore.push("assistant", reply);
        if (ttsOn) speak(reply);
      }, 450 + Math.random() * 550);
      return;
    }
    try {
      const data = await TL.api("/api/chat", { method: "POST", body: JSON.stringify({ message: text }) });
      typing(false);
      if (data.ok) {
        addMsg(data.reply, "bot");
        if (ttsOn) speak(data.reply);
      } else addMsg(data.error || "Something glitched — try again.", "bot");
    } catch {
      typing(false);
      addMsg("Network hiccup — I couldn't reach the server.", "bot");
    }
  }
  sendBtn.addEventListener("click", () => send());
  input.addEventListener("keydown", e => { if (e.key === "Enter") send(); });

  /* -------- quick chips */
  document.querySelectorAll(".chat-chips button").forEach(b =>
    b.addEventListener("click", () => send(b.dataset.q || b.textContent)));

  /* -------- TTS output */
  function speak(text) {
    if (!("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, "").slice(0, 600));
    u.rate = 1.02; u.pitch = 1.0;
    const voices = speechSynthesis.getVoices();
    const pick = voices.find(v => /en[-_](IN|GB|US)/i.test(v.lang) && /female|zira|samantha|google/i.test(v.name))
      || voices.find(v => /en/i.test(v.lang));
    if (pick) u.voice = pick;
    speechSynthesis.speak(u);
  }
  ttsBtn.addEventListener("click", () => {
    ttsOn = !ttsOn;
    ttsBtn.classList.toggle("on", ttsOn);
    if (!ttsOn && "speechSynthesis" in window) speechSynthesis.cancel();
    TL.toast(ttsOn ? "Voice replies on 🔊" : "Voice replies off 🔇", "info", 2000);
  });
  ttsBtn.classList.add("on");

  /* -------- voice input (Web Speech API) */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, recording = false;
  if (!SR) {
    micBtn.title = "Voice input not supported in this browser";
    micBtn.style.opacity = .4;
  } else {
    rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;

    let finalText = "";
    rec.onresult = e => {
      let interim = "";
      for (const r of e.results) (r.isFinal ? finalText += r[0].transcript : interim += r[0].transcript);
      input.value = finalText + interim;
    };
    rec.onend = () => {
      stopRec();
      const said = (finalText || input.value).trim();
      if (said) send(said, true);
      finalText = "";
    };
    rec.onerror = e => {
      stopRec();
      if (e.error === "not-allowed") TL.toast("Microphone blocked — allow mic access in the browser.", "error");
      else if (e.error !== "aborted") TL.toast("Couldn't hear you — try again.", "error");
      finalText = "";
    };
  }
  function startRec() {
    if (!rec) return;
    try {
      finalText = ""; input.value = "";
      rec.start(); recording = true;
      micBtn.classList.add("recording"); avatar.classList.add("listening");
      wave.classList.add("show"); input.classList.add("hidden");
      buildWave();
      addStatus("Listening… speak now");
    } catch { /* already started */ }
  }
  function stopRec() {
    recording = false;
    micBtn.classList.remove("recording"); avatar.classList.remove("listening");
    wave.classList.remove("show"); input.classList.remove("hidden");
    clearStatus();
  }
  micBtn.addEventListener("click", () => recording ? rec.stop() : startRec());

  function buildWave() {
    wave.innerHTML = "";
    for (let i = 0; i < 22; i++) {
      const bar = document.createElement("i");
      bar.style.animationDelay = (i * 45) + "ms";
      wave.appendChild(bar);
    }
  }
  let statusEl = null;
  function addStatus(t) {
    clearStatus();
    statusEl = document.createElement("div");
    statusEl.className = "msg status";
    statusEl.textContent = t;
    msgs.appendChild(statusEl); msgs.scrollTop = msgs.scrollHeight;
  }
  function clearStatus() { if (statusEl) { statusEl.remove(); statusEl = null; } }
})();

/* -------------------------------------------- global slider */
TL.animateBars = function (root) {
  (root || document).querySelectorAll(".bar > i[data-w]").forEach(el => {
    rAF(() => el.style.width = el.dataset.w + "%");
  });
};

/* ============================================================
   UI TRANSLATOR — English · हिंदी · ਪੰਜਾਬੀ (menus, buttons, key labels)
   Honest scope: menus & buttons are translated; analysis results
   and long copy stay in the language of your resume/data.
   ============================================================ */
(function i18n() {
  const DICT = {
    hi: {
      "nav.home": "होम", "nav.studio": "रिज्यूमे स्टूडियो", "nav.interview": "🎤 इंटरव्यू",
      "nav.media": "मीडिया लैब", "nav.video": "वीडियो लैब", "nav.dashboard": "डैशबोर्ड",
      "nav.login": "लॉगिन", "nav.start": "शुरू करें",
      "hero.eyebrow": "AI-संचालित ट्रुथ इंजन",
      "hero.title": "देखें <span class=\"text-grad\">AI-जनरेटेड</span> कंटेंट के पार।<br>बढ़ाएँ अपना <span class=\"text-grad\">करियर</span>।",
      "hero.lead": "TruthLens AI वीडियो और रिज्यूमे में AI के निशान पहचानता है — फिर स्कोर करता है, सुधारता है और करियर का रास्ता दिखाता है, ईमानदार और समझाने योग्य संभावना के साथ। कोई ब्लैक-बॉक्स फ़ैसला नहीं।",
      "hero.cta1": "🚀 रिज्यूमे स्टूडियो खोलें", "hero.cta2": "🎬 मीडिया लैब आज़माएँ",
      "hub.eyebrow": "हर फ़ीचर, एक बटन",
      "hub.title": "टूल चुनिए। <span class=\"text-grad\">दबाइए।</span> हो गया।",
      "hub.sub": "कोई खोजने की ज़रूरत नहीं — सभी 12 इंजन के अपने अलग बटन हैं।",
      "studio.eyebrow": "रिज्यूमे स्टूडियो",
      "studio.title": "एक अपलोड। <span class=\"text-grad\">सारे इंजन।</span>",
      "studio.sub": "क्वालिटी स्कोर, AI-राइटिंग स्कैन, वन-क्लिक फ़िक्सर और करियर मैचिंग — एक ही फ़ाइल से।",
      "dz.title": "अपना रिज्यूमे यहाँ डालें, या ब्राउज़ करने के लिए क्लिक करें",
      "dz.sub": "PDF · DOCX · TXT — अधिकतम 256 MB · यहीं प्रोसेस होता है, कहीं शेयर नहीं",
      "tb.check.b": "क्वालिटी चेक", "tb.check.s": "स्कोर /100 + सारे इश्यू",
      "tb.ai.b": "AI डिटेक्टर", "tb.ai.s": "संभावना + फ़्लैग किए वाक्य",
      "tb.fix.b": "ऑटो-रीजेनरेट", "tb.fix.s": "पूरा रिज्यूमे सुधारता है",
      "tb.career.b": "करियर व नौकरियाँ", "tb.career.s": "रडार फ़िट + लिस्टिंग",
      "tb.report.b": "PDF रिपोर्ट", "tb.report.s": "पूरा विश्लेषण डाउनलोड",
      "tb.jd.b": "जॉब मैच करें", "tb.jd.s": "स्कोर + टेलरिंग",
      "tb.heat.b": "हीटमैप", "tb.heat.s": "हर वाक्य का AI-लुक + ह्यूमनाइज़र",
      "tb.cl.b": "कवर लेटर", "tb.cl.s": "टेलर्ड + ईमानदार, एडिटेबल",
      "tb.ats.b": "ATS टेम्पलेट", "tb.ats.s": "4 मशीन-सेफ लेआउट",
      "chat.head": "Lens — करियर कोपायलट", "chat.sub": "ऑनलाइन · 🎙 वॉइस तैयार",
      "chat.ph": "Lens से कुछ भी पूछें…",
    },
    pa: {
      "nav.home": "ਹੋਮ", "nav.studio": "ਰੈਜ਼ਿਊਮੇ ਸਟੂਡੀਓ", "nav.interview": "🎤 ਇੰਟਰਵਿਊ",
      "nav.media": "ਮੀਡੀਆ ਲੈਬ", "nav.video": "ਵੀਡੀਓ ਲੈਬ", "nav.dashboard": "ਡੈਸ਼ਬੋਰਡ",
      "nav.login": "ਲੌਗਇਨ", "nav.start": "ਸ਼ੁਰੂ ਕਰੋ",
      "hero.eyebrow": "AI-ਸੰਚਾਲਿਤ ਟਰੂਥ ਇੰਜਣ",
      "hero.title": "<span class=\"text-grad\">AI-ਬਣਾਈ</span> ਸਮੱਗਰੀ ਦੇ ਪਰਦੇ ਪਿੱਛੇ ਵੇਖੋ।<br>ਆਪਣਾ <span class=\"text-grad\">ਕਰੀਅਰ</span> ਵਧਾਓ।",
      "hero.lead": "TruthLens AI ਵੀਡੀਓ ਤੇ ਰੈਜ਼ਿਊਮੇ ਵਿੱਚ AI ਦੇ ਨਿਸ਼ਾਨ ਲੱਭਦਾ ਹੈ — ਫਿਰ ਸਕੋਰ ਕਰਦਾ ਹੈ, ਸੁਧਾਰਦਾ ਹੈ ਤੇ ਕਰੀਅਰ ਦਾ ਰਸਤਾ ਦੱਸਦਾ ਹੈ, ਇਮਾਨਦਾਰ ਤੇ ਸਮਝਾਉਣ-ਯੋਗ ਸੰਭਾਵਨਾ ਨਾਲ। ਕੋਈ ਬਲੈਕ-ਬੌਕਸ ਫ਼ੈਸਲਾ ਨਹੀਂ।",
      "hero.cta1": "🚀 ਰੈਜ਼ਿਊਮੇ ਸਟੂਡੀਓ ਖੋਲ੍ਹੋ", "hero.cta2": "🎬 ਮੀਡੀਆ ਲੈਬ ਅਜ਼ਮਾਓ",
      "hub.eyebrow": "ਹਰ ਫੀਚਰ, ਇੱਕ ਬਟਨ",
      "hub.title": "ਟੂਲ ਚੁਣੋ। <span class=\"text-grad\">ਦਬਾਓ।</span> ਹੋ ਗਿਆ।",
      "hub.sub": "ਲੱਭਣ ਦੀ ਲੋੜ ਨਹੀਂ — ਸਾਰੇ 12 ਇੰਜਣਾਂ ਦੇ ਆਪਣੇ ਵੱਖਰੇ ਬਟਨ ਹਨ।",
      "studio.eyebrow": "ਰੈਜ਼ਿਊਮੇ ਸਟੂਡੀਓ",
      "studio.title": "ਇੱਕ ਅੱਪਲੋਡ। <span class=\"text-grad\">ਸਾਰੇ ਇੰਜਣ।</span>",
      "studio.sub": "ਕੁਆਲਿਟੀ ਸਕੋਰ, AI-ਰਾਈਟਿੰਗ ਸਕੈਨ, ਇੱਕ-ਕਲਿੱਕ ਫਿਕਸਰ ਤੇ ਕਰੀਅਰ ਮੈਚਿੰਗ — ਇੱਕ ਹੀ ਫਾਈਲ ਤੋਂ।",
      "dz.title": "ਆਪਣਾ ਰੈਜ਼ਿਊਮੇ ਇੱਥੇ ਸੁੱਟੋ, ਜਾਂ ਬ੍ਰਾਊਜ਼ ਕਰਨ ਲਈ ਕਲਿੱਕ ਕਰੋ",
      "dz.sub": "PDF · DOCX · TXT — ਵੱਧ ਤੋਂ ਵੱਧ 256 MB · ਇੱਥੇ ਹੀ ਪ੍ਰੋਸੈਸ ਹੁੰਦਾ, ਕਿਤੇ ਸ਼ੇਅਰ ਨਹੀਂ",
      "tb.check.b": "ਕੁਆਲਿਟੀ ਚੈੱਕ", "tb.check.s": "ਸਕੋਰ /100 + ਸਾਰੇ ਮੁੱਦੇ",
      "tb.ai.b": "AI ਡਿਟੈਕਟਰ", "tb.ai.s": "ਸੰਭਾਵਨਾ + ਫਲੈੱਗ ਕੀਤੇ ਵਾਕ",
      "tb.fix.b": "ਆਟੋ-ਰੀਜਨਰੇਟ", "tb.fix.s": "ਪੂਰਾ ਰੈਜ਼ਿਊਮੇ ਸੁਧਾਰਦਾ",
      "tb.career.b": "ਕਰੀਅਰ ਤੇ ਨੌਕਰੀਆਂ", "tb.career.s": "ਰਾਡਾਰ ਫਿਟ + ਲਿਸਟਿੰਗ",
      "tb.report.b": "PDF ਰਿਪੋਰਟ", "tb.report.s": "ਪੂਰਾ ਵਿਸ਼ਲੇਸ਼ਣ ਡਾਊਨਲੋਡ",
      "tb.jd.b": "ਜੌਬ ਮੈਚ ਕਰੋ", "tb.jd.s": "ਸਕੋਰ + ਟੇਲਰਿੰਗ",
      "tb.heat.b": "ਹੀਟਮੈਪ", "tb.heat.s": "ਹਰ ਵਾਕ ਦਾ AI-ਲੁੱਕ + ਹਿਊਮਨਾਈਜ਼ਰ",
      "tb.cl.b": "ਕਵਰ ਲੈਟਰ", "tb.cl.s": "ਟੇਲਰਡ + ਇਮਾਨਦਾਰ, ਐਡਿਟੇਬਲ",
      "tb.ats.b": "ATS ਟੈਮਪਲੇਟ", "tb.ats.s": "4 ਮਸ਼ੀਨ-ਸੇਫ ਲੇਆਊਟ",
      "chat.head": "Lens — ਕਰੀਅਰ ਕੋਪਾਇਲਟ", "chat.sub": "ਆਨਲਾਈਨ · 🎙 ਵੌਇਸ ਤਿਆਰ",
      "chat.ph": "Lens ਨੂੰ ਕੁਝ ਵੀ ਪੁੱਛੋ…",
    },
  };

  function apply(lang) {
    const dict = DICT[lang] || null;
    document.querySelectorAll("[data-i18n]").forEach(el => {
      if (!el.dataset.i18nOrig) el.dataset.i18nOrig = el.innerHTML;
      const v = dict ? dict[el.dataset.i18n] : null;
      el.innerHTML = (v != null) ? v : el.dataset.i18nOrig;
    });
    document.querySelectorAll("[data-i18n-ph]").forEach(el => {
      if (!el.dataset.i18nOrigPh) el.dataset.i18nOrigPh = el.placeholder;
      const v = dict ? dict[el.dataset.i18nPh] : null;
      el.placeholder = (v != null) ? v : el.dataset.i18nOrigPh;
    });
    document.documentElement.lang = lang;
    try { localStorage.setItem("tl-lang", lang); } catch { /* private mode */ }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const sel = document.getElementById("langSelect");
    let cur = "en";
    try { cur = localStorage.getItem("tl-lang") || "en"; } catch { /* ignore */ }
    if (!DICT[cur]) cur = "en";
    if (sel) sel.value = cur;
    if (cur !== "en") apply(cur);
    if (sel) sel.addEventListener("change", () => {
      apply(sel.value);
      const notes = {
        hi: "मेनू और बटन अनुवादित ✔ — विश्लेषण परिणाम आपके डेटा की भाषा में रहेंगे",
        pa: "ਮੇਨੂ ਤੇ ਬਟਨ ਅਨੁਵਾਦਿਤ ✔ — ਵਿਸ਼ਲੇਸ਼ਣ ਨਤੀਜੇ ਤੁਹਾਡੇ ਡੇਟਾ ਦੀ ਭਾਸ਼ਾ ਵਿੱਚ ਰਹਿਣਗੇ",
        en: "Menus & buttons in English ✔",
      };
      if (window.TL && TL.toast) TL.toast(notes[sel.value] || notes.en, "info", 4200);
    });
  });
  window.TL_I18N = { apply };
})();

/* ============================================================
   GLOBAL ASYNC FAILURE NET — an unhandled promise rejection used
   to die invisibly in the console (the "click does nothing" bug
   class). Now every silent failure surfaces as a visible toast.
   ============================================================ */
window.addEventListener("unhandledrejection", ev => {
  const raw = ev.reason && (ev.reason.message || ev.reason.error || ev.reason);
  if (window.TL && TL.toast)
    TL.toast("⚠️ That action hit an unexpected error — " + String(raw).slice(0, 130) +
             ". Please try again; if it repeats, reload the page.", "error", 7000);
  // keep it in the console too, for debugging
});
