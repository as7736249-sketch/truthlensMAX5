/* ============================================================
   TruthLens AI — Browser file extraction (no server needed)
   · isBinaryText  – pasted-binary guard
   · extractPDF    – lightweight PDF text layer (Flate streams + Tj/TJ ops)
   · extractDOCX   – real ZIP+XML reader (word/document.xml)
   Uses the built-in DecompressionStream (Chrome/Edge/Safari 16.4+/Firefox).
   ============================================================ */
"use strict";
const TLX = {};
if (typeof window !== "undefined") window.TLX = TLX;

/* ------------------------------------------------ binary guard */
TLX.isBinaryText = function (text) {
  if (!text || !text.length) return null;
  const head = text.slice(0, 60000);
  if (head.indexOf(String.fromCharCode(0)) !== -1) return "binary";  // NUL byte
  if (/^%PDF-/i.test(head.trimStart())) return "binary";
  if (head.charCodeAt(0) === 0x50 && head.charCodeAt(1) === 0x4b) return "binary"; // ZIP/DOCX sig
  // pasted PDF internals (all-printable, so the ctrl-ratio below misses them):
  // e.g. "</Type/Catalog/Pages 2 0 R/Lang(en) ..." fragments of a raw PDF
  if (/\/Type\s*\/Catalog|\/StructTreeRoot|endstream\s*endobj|\/FlateDecode|\/Pages\s+\d+\s+0\s+R/.test(head))
    return "pdf-internals";
  let ctrl = 0;
  for (let i = 0; i < head.length; i++) {
    const c = head.charCodeAt(i);
    if (c < 9 || (c > 13 && c < 32)) ctrl++;
  }
  return ctrl / head.length > 0.02 ? "binary" : null;
};

/* ------------------------------------------------ inflate util */
async function inflateRaw(u8) {
  if (typeof DecompressionStream === "undefined" || typeof ReadableStream === "undefined")
    throw new Error("UNSUPPORTED_BROWSER: can't decompress PDF/DOCX streams inline. Try a current Chrome/Edge/Safari, or paste plain text instead.");
  const tryFmt = async fmt => {
    const ds = new DecompressionStream(fmt);
    const rs = new ReadableStream({ start(c) { c.enqueue(u8); c.close(); } });
    const reader = rs.pipeThrough(ds).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
  };
  try { return await tryFmt("deflate"); }       // zlib-wrapped
  catch { return await tryFmt("deflate-raw"); } // raw deflate
}

const latin1 = u8 => { let s = ""; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return s; };

/* ASCII85 (Adobe variant) decode — needed because ReportLab & many writers
   emit [/ASCII85Decode /FlateDecode] stream filters. */
function a85decode(str) {
  const out = [];
  let group = 0, count = 0;
  const total = str.length;
  for (let i = 0; i < total; i++) {
    const c = str.charCodeAt(i);
    if (c === 0x7e && str.charCodeAt(i + 1) === 0x3e) break;  // ~>
    if (c === 0x7a && count === 0) { out.push(0, 0, 0, 0); continue; } // 'z' = 4 zeros
    if (c <= 32 || c === 0x7f) continue;                        // whitespace
    const v = c - 33;
    if (v < 0 || v > 84) throw new Error("bad a85 char");
    group = group * 85 + v;
    count++;
    if (count === 5) {
      out.push(Math.floor(group / 16777216) & 255, Math.floor(group / 65536) & 255,
               Math.floor(group / 256) & 255, group & 255);
      group = 0; count = 0;
    }
  }
  if (count > 0) {
    for (let k = count; k < 5; k++) group = group * 85 + 84;
    const bytes = [Math.floor(group / 16777216) & 255, Math.floor(group / 65536) & 255,
                   Math.floor(group / 256) & 255, group & 255];
    out.push(...bytes.slice(0, count - 1));
  }
  return new Uint8Array(out);
}

async function inflateMaybeA85(raw) {
  try { return await inflateRaw(raw); }
  catch { return await inflateRaw(a85decode(latin1(raw))); }
}

/* ============================================================
   PDF — letter-grade text extraction for text-based PDFs
   ============================================================ */
TLX.extractPDF = async function (arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (!headIs(bytes, "%PDF-")) throw new Error("Not a PDF file.");

  // --- collect every Flate stream in the file
  const streams = [];
  const BIN = bytes;
  // Token-safe `stream` matching: the raw 6 bytes also occur inside
  // "endstream" AND inside embedded-font binaries (the TTF name table holds
  // "Bitstream Vera Sans"!). A false match makes the scanner swallow the real
  // page-content stream — the exact cause of "no readable text" on subset
  // PDFs. Require: preceding byte is NOT alphanumeric, following byte IS the
  // spec-mandated EOL (PDF 32000-1 §7.3.8).
  const isAz = c => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  let pos = 0, found = 0;
  while (pos < BIN.length) {
    if (BIN[pos] === 0x73 && matchAscii(BIN, pos, "stream")
        && !isAz(BIN[pos - 1] || 0)
        && (BIN[pos + 6] === 13 || BIN[pos + 6] === 10)) {
      let s = pos + 6;
      if (BIN[s] === 13) s++; if (BIN[s] === 10) s++;
      let e = s;
      while (e < BIN.length && !(matchAscii(BIN, e, "endstream"))) e++;
      streams.push(BIN.subarray(s, e - (BIN[e - 1] === 10 ? (BIN[e - 2] === 13 ? 2 : 1) : 0)));
      pos = e + 9; found++;
      if (found > 400) break;
    } else pos++;
  }

  const decoded = [];
  // Method counters — surfaced to the page so ANY user can report exactly
  // which encoding their PDF used ("upload diagnostics", TLX.lastDiag).
  const diag = { total: 0, flate: 0, a85flate: 0, plain: 0, a85only: 0, skipped: 0 };
  const GATE = /\bTj\b|\bTJ\b| beginbfchar| beginbfrange|begincmap/;
  for (const raw of streams) {
    if (!raw.length) continue;
    diag.total++;
    try {
      const data = await Promise.race([inflateRaw(raw), timeout(6000)]);
      decoded.push(latin1(data)); diag.flate++; continue;
    } catch (e) {
      if (String(e && e.message).startsWith("UNSUPPORTED_BROWSER:")) throw e;
    }
    try {
      const data = await Promise.race([inflateRaw(a85decode(latin1(raw))), timeout(6000)]);
      decoded.push(latin1(data)); diag.a85flate++; continue;
    } catch { /* fall through to no-compression classes */ }
    if (raw.length < 3 * 1024 * 1024) {
      // NO compression at all (jsPDF & many HTML→PDF builders write plain
      // streams) — or ASCII85 WITHOUT Flate. Accept the bytes only when they
      // truly look like text operators or a CMap; font/image junk stays out.
      try {
        let plain = latin1(raw), method = "plain";
        if (!GATE.test(plain)) {
          try {
            const p2 = latin1(a85decode(plain));
            if (GATE.test(p2)) { plain = p2; method = "a85only"; }
          } catch { /* keep raw */ }
        }
        if (GATE.test(plain)) { decoded.push(plain); diag[method]++; }
        else diag.skipped++;
      } catch (e) { diag.skipped++; }
    } else diag.skipped++;
  }

  // strip marked-content dictionaries like <</Lang (en-IN)/ActualText(...)>>
  // INSIDE-OUT — tagged PDFs (Word/Chrome/WPS) wrap every line in these, and
  // naive string matching would otherwise leak metadata (the "en-IN spam" bug)
  let content = decoded.join("\n");
  for (let pass = 0; pass < 8 && /<</.test(content); pass++)
    content = content.replace(/<<(?:[^<>]|<[^<>]*>)*>>/g, " ");

  // --- ToUnicode CMaps ------------------------------------------------------
  // Builder PDFs (Canva, Chrome print, resume sites) write text as HEX glyph
  // ids — <0024002f> Tj / [<0024> -40 <002f>] TJ — with SUBSET fonts, so the
  // bytes are meaningless without the font's ToUnicode CMap. Collect every
  // CMap in the file (they are plain bfchar/bfrange tables inside streams) and
  // merge; collisions between fonts keep the first mapping (single-typeface
  // resumes — the dominant case — never collide).
  const glyphMap = buildGlyphMap(content);
  // Blank the CMap tables themselves: their `[<0052> <0044>]` arrays perfectly
  // mimic a TJ operator and would swallow the real text operators between them.
  content = content.replace(/beginbfchar[\s\S]*?endbfchar|beginbfrange[\s\S]*?endbfrange|begincmap[\s\S]*?endcmap/g, " ");
  // upload diagnostics — shown next to the loaded file so users can report
  // exactly which encoding class their PDF used
  diag.cmap = glyphMap.size;
  diag.hex = /<[0-9A-Fa-f]{4,}>\s*Tj|\[[^\]]*<[0-9A-Fa-f]{4,}>/.test(content);
  TLX.lastDiag = { ...diag, short: diagLabel(diag) };
  // strategy-1 fallback material: /ActualText(...) or /ActualText<FEFF...> already
  // removed above with the dicts — captured first so glyph-less PDFs still work
  const actualTexts = [];
  const bare = decoded.join("\n");
  const atRe = /\/ActualText\s*(?:\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f]+)>)/g;
  let am;
  while ((am = atRe.exec(bare)) !== null) {
    if (am[2]) {
      const hex = am[2].length % 4 === 0 ? am[2].slice(4).replace(/(..)(..)/g, "$2$1") : am[2];
      let t = "";
      for (let i = 4; i + 4 <= am[2].length; i += 4) t += String.fromCharCode(parseInt(am[2].slice(i, i + 4), 16));
      actualTexts.push(t.replace(/\u0000/g, ""));
    } else actualTexts.push(pdfStr(am[1] || ""));
  }

  if (!/\b(Tj|TJ)\b/.test(content)) {
    const at = actualTexts.join(" ").replace(/\s+/g, " ").trim();
    if (at.split(" ").filter(Boolean).length >= 8) return at;
    throw new Error("This PDF has no extractable text layer (it may be scanned/photographed). Convert with a real PDF export, or paste the text.");
  }

  // --- pull text-showing operators, in document order.
  //  Literal strings (..) AND hex strings <..> (subset fonts) ·
  //  Tm / ET / Td / TD / T* = line boundaries · TJ gaps ≤ -100 = word space.
  const chunks = [];
  const re = /(\((?:\\.|[^\\()])*\)\s*Tj)|(<[0-9A-Fa-f\s]+>\s*Tj)|(\[(?:[^\]]|\][^T])*\]\s*TJ)|(\((?:\\.|[^\\()])*\)\s*')|(\((?:\\.|[^\\()])*\)\s*")|(\bT\*\b)|(\bTd\b)|(\bTD\b)|(\bTm\b)|(\bET\b)/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    if (m[6] || m[7] || m[8] || m[9] || m[10]) { chunks.push("\n"); continue; }
    if (m[2]) { // hex Tj — subset-font glyph ids decoded via ToUnicode CMap
      chunks.push(decodeHex(m[2].slice(1, m[2].lastIndexOf(">")), glyphMap));
      continue;
    }
    if (m[3]) { // TJ array — literal + hex members, numbers = kerning
      const inner = m[3].slice(1, m[3].lastIndexOf("]"));
      const parts = [];
      const sre = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g;
      let sm;
      while ((sm = sre.exec(inner)) !== null) {
        if (sm[1] !== undefined) parts.push(remapLiteral(pdfStr(sm[1]), glyphMap));
        else if (sm[2] !== undefined) parts.push(decodeHex(sm[2], glyphMap));
        else if (parseFloat(sm[3]) < -100) parts.push(" "); // pdfminer-style word gap
      }
      chunks.push(parts.join(""));
      continue;
    }
    const lit = (m[1] || m[4] || m[5]);
    if (lit) chunks.push(remapLiteral(pdfStr(lit.slice(1, lit.lastIndexOf(")"))), glyphMap));
  }

  let text = "";
  const wordChar = c => !!c && /[A-Za-z0-9]/.test(c);
  let lastLen = 99;
  for (const c of chunks) {
    if (c === "\n") { text += "\n"; lastLen = 0; continue; }
    const prev = text.replace(/\n+$/, "").slice(-1);
    // Smart space between word-runs — but NOT between single glyphs: per-letter
    // emitters (one Tj per character, common in WPS/builder PDFs) would
    // splinter into "A Y U S H", which enables engines but yields broken
    // output — the "uploaded fine, functions look dead" trap.
    if (wordChar(prev) && wordChar(c.trimStart()[0]) && lastLen > 1 && c.trim().length > 1)
      text += " ";
    text += c;
    if (c.trim().length) lastLen = c.trim().length;
  }
  text = text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (text.split(/\s+/).filter(Boolean).length < 8) {
    // glyph-less tagged PDF (WPS/Chrome 'Text' placeholders only) → use /ActualText
    const at = actualTexts.join(" ").replace(/\s+/g, " ").trim();
    if (at.split(" ").filter(Boolean).length >= 8) return at;
    throw new Error("Almost no readable text found in that PDF — it may be scanned or heavily encoded. Paste the text instead, or upload a DOCX export (DOCX always extracts perfectly).");
  }
  junkGuard(text, "PDF");
  return text;
};

/* If extraction produced metadata-noise rather than prose (one token repeated
   dozens of times), refuse politely instead of spamming the textarea. */
function junkGuard(text, kind) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 12) return;
  const freq = {};
  for (const w of words) freq[w] = (freq[w] || 0) + 1;
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
  if (top[1] >= 20 && top[1] / words.length > 0.4)
    throw new Error(`That ${kind} decoded into garbage (likely a broken export), not resume text. Try opening it, copying the text manually, and pasting it here instead.`);
}

function pdfStr(s) {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (_, g) => {
    if (g === "n") return "\n"; if (g === "r") return "\r"; if (g === "t") return "\t";
    if (g === "b") return "\b"; if (g === "f") return "\f";
    if (g === "(" || g === ")" || g === "\\") return g;
    if (/\n|\r/.test(g)) return "";
    return String.fromCharCode(parseInt(g, 8) & 0xff);
  });
}

/* ------------- subset-font support: ToUnicode CMap + hex glyph strings ------
   Builder-made PDFs show every word as <0024002f> Tj (glyph ids, not letters).
   The font's ToUnicode CMap — usually embedded as its own Flate stream —
   translates ids back to real characters. */
function buildGlyphMap(content) {
  const map = new Map();
  const uniFromHex = h => {
    let out = "";
    for (let i = 0; i + 4 <= h.length; i += 4)
      out += String.fromCharCode(parseInt(h.substr(i, 4), 16));
    return out;
  };
  const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
  const bfchar = /beginbfchar([\s\S]*?)endbfchar/g;
  let blk, pr;
  while ((blk = bfchar.exec(content)) !== null) {
    pairRe.lastIndex = 0;
    while ((pr = pairRe.exec(blk[1])) !== null) {
      const k = parseInt(pr[1], 16);
      if (!map.has(k)) map.set(k, uniFromHex(pr[2]));
    }
  }
  const rngRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>|<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[((?:\s*<[0-9A-Fa-f]+>)+)\]/g;
  const bfrange = /beginbfrange([\s\S]*?)endbfrange/g;
  let rm;
  while ((blk = bfrange.exec(content)) !== null) {
    rngRe.lastIndex = 0;
    while ((rm = rngRe.exec(blk[1])) !== null) {
      if (rm[6] !== undefined) { // <lo> <hi> [<d1> <d2> ...]
        const lo = parseInt(rm[4], 16);
        (rm[6].match(/<([0-9A-Fa-f]+)>/g) || []).forEach((d, i) => {
          const k = lo + i; if (!map.has(k)) map.set(k, uniFromHex(d.slice(1, -1)));
        });
      } else { // <lo> <hi> <startCode>
        const lo = parseInt(rm[1], 16), hi = parseInt(rm[2], 16);
        let start = parseInt(rm[3], 16);
        for (let k = lo; k <= hi && k - lo < 2000; k++, start++)
          if (!map.has(k)) map.set(k, String.fromCharCode(start));
      }
    }
  }
  return map;
}

function decodeHex(hexRaw, map) {
  const hex = hexRaw.replace(/\s+/g, "");
  if (!hex) return "";
  if (map && map.size) {
    const lens = new Set();
    for (const k of map.keys()) lens.add(k > 0xff ? 4 : 2);
    const order = [...lens].sort((a, b) => b - a);      // longest code first
    const step = order[order.length - 1];               // resync step = shortest
    let out = "";
    for (let i = 0; i < hex.length;) {
      let hit = false;
      for (const L of order) {
        if (i + L <= hex.length) {
          const code = parseInt(hex.substr(i, L), 16);
          if (map.has(code)) { out += map.get(code); i += L; hit = true; break; }
        }
      }
      if (!hit) {
        // 8-bit text disguised as one 2-byte unit ("5059" = 'P','Y') — happens
        // when a multi-width CMap font coexists with plain hex strings
        const hi = parseInt(hex.substr(i, 2), 16), lo = parseInt(hex.substr(i + 2, 2), 16);
        if (i + 4 <= hex.length && hi >= 32 && hi < 127 && lo >= 32 && lo < 127) {
          out += String.fromCharCode(hi, lo); i += 4;
        } else i += step;                               // unmapped glyph → skip
      }
    }
    return out;
  }
  // No CMap anywhere: guess between 8-bit hex (<48656C> = "Hel") and
  // UTF-16BE hex (<00480065> = "He") by which reads as more printable ASCII.
  const read = L => {
    let o = "";
    for (let i = 0; i + L <= hex.length; i += L) {
      const c = parseInt(hex.substr(i, L), 16);
      if (c === 10 || c >= 32) o += String.fromCharCode(c);
    }
    return o;
  };
  const score = s => s.length ? s.split("").filter(c => /[\x20-\x7E\n]/.test(c)).length / s.length : 0;
  const d8 = read(2), d16 = read(4);
  return score(d16) > score(d8) * 1.15 ? d16 : d8;
}

/* Subset fonts also appear as LITERAL strings whose bytes are 1-byte glyph
   codes (ReportLab style): "(...)" full of control chars. If a string is
   mostly weird bytes that are valid CMap keys, translate it through the map;
   ordinary text (Printable ASCII) is returned untouched. */
function remapLiteral(s, map) {
  if (!map || !map.size || !s) return s;
  let odd = 0, hits = 0, n = 0;
  for (const c of s) {
    const k = c.charCodeAt(0);
    if (k === 32 || k === 9) continue;
    n++;
    if (map.has(k)) hits++;
    if (k < 32 || k > 126) odd++;
  }
  if (!n || odd / n < 0.25 || hits / n < 0.6) return s;
  let out = "";
  for (const c of s) {
    const k = c.charCodeAt(0);
    out += map.has(k) ? map.get(k) : (k < 32 ? "" : c);
  }
  return out;
}

/* Human label for the decode path taken — one glance tells support exactly
   which of the five stream classes a given PDF used. */
function diagLabel(d) {
  const parts = [];
  if (d.flate) parts.push(`Flate×${d.flate}`);
  if (d.a85flate) parts.push(`A85+Flate×${d.a85flate}`);
  if (d.plain) parts.push(`plain×${d.plain}`);
  if (d.a85only) parts.push(`A85-only×${d.a85only}`);
  if (d.cmap) parts.push(`CMap ${d.cmap}`);
  if (d.hex) parts.push("hex-glyphs");
  if (d.skipped) parts.push(`skipped ${d.skipped}`);
  return parts.join(" · ") || "no text streams decoded";
}

function headIs(u8, sig) { return matchAscii(u8, 0, sig); }
function matchAscii(u8, off, s) {
  for (let i = 0; i < s.length; i++) if (u8[off + i] !== s.charCodeAt(i)) return false;
  return true;
}
function strIdx(u8, s) { return -1; }
function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)); }

/* ============================================================
   DOCX — read the ZIP, inflate word/document.xml, strip XML
   ============================================================ */
TLX.extractDOCX = async function (arrayBuffer) {
  const u8 = new Uint8Array(arrayBuffer);
  if (!(u8[0] === 0x50 && u8[1] === 0x4b)) throw new Error("Not a DOCX file.");

  let pos = 0, target = null;
  while (pos < u8.length - 30) {
    if (!(u8[pos] === 0x50 && u8[pos + 1] === 0x4b && u8[pos + 2] === 0x03 && u8[pos + 3] === 0x04)) { pos++; continue; }
    const method = u8[pos + 8] | (u8[pos + 9] << 8);
    const csize = readU32(u8, pos + 18);
    const nlen = u8[pos + 26] | (u8[pos + 27] << 8);
    const elen = u8[pos + 28] | (u8[pos + 29] << 8);
    const name = latin1(u8.subarray(pos + 30, pos + 30 + nlen));
    const dataStart = pos + 30 + nlen + elen;
    if (name === "word/document.xml") {
      target = { method, start: dataStart, csize };
      break;
    }
    pos = csize > 0 ? dataStart + csize : pos + 4;
  }
  if (!target) throw new Error("word/document.xml not found — is this really a DOCX?");

  let xmlBytes = u8.subarray(target.start, target.start + target.csize);
  if (target.method === 8) {
    try { xmlBytes = await inflateRaw(xmlBytes); }
    catch (e) {
      if (String(e && e.message).startsWith("UNSUPPORTED_BROWSER:")) throw e;
      throw new Error("Couldn't decompress the DOCX — the file may be corrupt.");
    }
  }
  let xml;
  try { xml = new TextDecoder("utf-8", { fatal: true }).decode(xmlBytes); }
  catch { xml = latin1(xmlBytes); }

  // Extract ONLY <w:t> run contents — metadata/attributes (<w:lang w:val="en-IN"/>,
  // rsids, fonts, theme names…) can never leak into the text this way, no matter
  // which producer (Word India, Google Docs, WPS, LibreOffice) wrote the file.
  const entities = t => t
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
  const parts = [];
  const re2 = new RegExp("<w:t\\b[^>]*>([^<]*)</w:t>|<w:tab\\b[^>]*/>|<w:br\\b[^>]*/>|</w:p>|</w:tr>", "g");
  let m2;
  while ((m2 = re2.exec(xml)) !== null) {
    if (m2[1] !== undefined) parts.push(entities(m2[1]));
    else if (m2[0].startsWith("<w:tab")) parts.push(" ");
    else parts.push("\n");
  }
  let text = parts.join("")
    .replace(/\r/g, "").replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  if (text.split(/\s+/).filter(Boolean).length < 8)
    throw new Error("Couldn't read meaningful text from that DOCX — it may use an unusual internal format (paste the text instead).");
  junkGuard(text, "DOCX");
  return text;
};

function readU32(u8, off) {
  return (u8[off] | (u8[off + 1] << 8) | (u8[off + 2] << 16) | (u8[off + 3] << 24)) >>> 0;
}

/* ------------------------------------------------ smart entry */
TLX.extract = async function (file) {
  const name = (file.name || "").toLowerCase();
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  // sniff the REAL type first — a PDF renamed to "resume.txt" still begins
  // with %PDF-, and ASCII85-printable PDFs would otherwise slip past the
  // binary check and dump raw internals into the textarea
  if (headIs(u8, "%PDF-")) return { text: await TLX.extractPDF(buf), kind: "pdf" };
  if (u8[0] === 0x50 && u8[1] === 0x4b) return { text: await TLX.extractDOCX(buf), kind: "docx" };
  if (name.endsWith(".pdf")) return { text: await TLX.extractPDF(buf), kind: "pdf" };
  if (name.endsWith(".docx")) return { text: await TLX.extractDOCX(buf), kind: "docx" };
  const text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (TLX.isBinaryText(text))
    throw new Error("That file looks binary — can't read it as text. If it's really a PDF or DOCX, rename it with its true extension (.pdf / .docx) and open it again.");
  return { text, kind: "txt" };
};

if (typeof module !== "undefined" && module.exports) module.exports = TLX;
