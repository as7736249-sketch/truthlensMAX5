/* Extraction hardening suite — locks the "PDF uploads but no text" incident.
   Run:  node tests/extract_hardened_test.js        (node ≥ 18, no deps)

   Covers the two subset-font encodings that made builder PDFs (Canva/Chrome/
   ReportLab-style) extract to nothing:
     1. LITERAL strings whose bytes are 1-byte glyph codes  (tests/fixtures/subset_hex.pdf — real ReportLab file)
     2. HEX glyph strings <0100…> Tj / [<…>] TJ              (tests/fixtures/hexglyph_cmap.pdf — parser-grade synthetic)
   Plus regressions: core-font literal PDFs, DOCX, scanned-like shell error,
   and the binary-guard. */
"use strict";
const fs = require("fs");
const path = require("path");

const TLX = require("../demo/assets/extract.js");
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name}  ${extra}`); }
};
const toAB = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const asFile = p => ({ name: path.basename(p), arrayBuffer: async () => toAB(fs.readFileSync(p)) });
const F = (...a) => path.join(__dirname, "fixtures", ...a);
const S = (...a) => path.join(__dirname, "..", "samples", ...a);

(async () => {
  console.log("\n§1 subset-font PDFs (the reported incident)");

  // 1. real ReportLab subset-TTF PDF — glyph codes inside literal strings
  let t = await TLX.extract(await asFile(F("subset_hex.pdf")));
  ok("subset_hex.pdf extracts via ToUnicode remap", /AYUSH/i.test(t.text) && /Flask/i.test(t.text));
  ok("subset_hex.pdf ≥ 40 real words", t.text.split(/\s+/).filter(Boolean).length >= 40,
     `got ${t.text.split(/\s+/).filter(Boolean).length}`);
  ok("no control-char garbage leaks", !/[\x01\x0c\x07]/.test(t.text));
  ok("diagnostics: CMap reported for subset fonts",
     TLX.lastDiag && TLX.lastDiag.cmap > 0 && /CMap/.test(TLX.lastDiag.short),
     JSON.stringify(TLX.lastDiag));

  // 2. synthetic hex-glyph + CMap (bfchar + bfrange + TJ gaps)
  t = await TLX.extract(await asFile(F("hexglyph_cmap.pdf")));
  const flat = t.text.replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
  ok("hex Tj decoded via bfchar (HELLO)", /hello/i.test(flat), JSON.stringify(flat.slice(0, 60)));
  ok("hex bfrange decoded (WX…RD)", /WX/.test(flat) && /RD/.test(flat), JSON.stringify(flat.slice(0, 80)));
  ok("large TJ gap became a word space", /HELLO W|\] RD|Z \[/.test(flat));
  ok("8-bit hex without per-code CMap kept letters (PYTHON)", /PYTHON/.test(flat));

  // 3. jsPDF-style: PLAIN uncompressed content stream (previously skipped!)
  t = await TLX.extract(await asFile(F("plain_uncompressed.pdf")));
  ok("uncompressed plain stream PDF extracts", /AYUSH/i.test(t.text) && /Flask/.test(t.text));
  ok("diagnostics: plain stream counted", TLX.lastDiag.plain >= 1, JSON.stringify(TLX.lastDiag));

  // 4. ASCII85 without Flate (older distiller style)
  t = await TLX.extract(await asFile(F("a85_only.pdf")));
  ok("ASCII85-only stream PDF extracts", /AYUSH/i.test(t.text) && /MySQL/.test(t.text));

  // 5. per-letter emitters (WPS/builders): single-glyph Tj runs must join
  t = await TLX.extract(await asFile(F("letter_by_letter.pdf")));
  ok("per-letter glyphs join into words (no 'A Y U S H' splinter)",
     /AYUSH SHARMA/.test(t.text) && !/A Y U S H/.test(t.text), JSON.stringify(t.text.slice(0, 50)));
  ok("word boundaries preserved for per-letter runs", /Flask/.test(t.text) && /resume/.test(t.text));


  console.log("\n§2 regressions — everything that worked before still works");

  t = await TLX.extract(await asFile(F("plain_helv.pdf")));
  ok("plain core-font PDF still extracts", /AYUSH/i.test(t.text) && /MySQL/i.test(t.text));
  ok("diagnostics: compressed stream counted", (TLX.lastDiag.flate + TLX.lastDiag.a85flate) >= 1, JSON.stringify(TLX.lastDiag));

  t = await TLX.extract(await asFile(S("sample_resume.pdf")));
  ok("repo sample PDF extracts (≥ 25 words)", t.text.split(/\s+/).filter(Boolean).length >= 25);

  t = await TLX.extract(await asFile(S("sample_resume.docx")));
  ok("repo sample DOCX extracts (≥ 25 words)", t.text.split(/\s+/).filter(Boolean).length >= 25);

  t = await TLX.extract(await asFile(F("sample_resume.txt")));
  ok("plain .txt passes through", /resume|engineer|python/i.test(t.text));

  console.log("\n§3 honest failure paths (no crashes, clear messages)");

  await TLX.extract(await asFile(F("scanned_like.pdf"))).then(
    () => ok("scanned-like PDF rejected politely", false, "no error thrown"),
    e => ok("scanned-like PDF rejected politely", /no extractable text layer|Almost no readable/.test(e.message)));

  const bin = Buffer.concat([Buffer.from([0, 159, 146, 150]), crypto.getRandomValues(Buffer.alloc(600))]);
  await TLX.extract({ name: "evil.txt", arrayBuffer: async () => toAB(bin) }).then(
    () => ok("binary-as-.txt rejected", false, "no error thrown"),
    e => ok("binary-as-.txt rejected", /binary/.test(e.message)));

  console.log(`\n${"=".repeat(52)}\nEXTRACT HARDENING: ${pass} passed, ${fail} failed\n${"=".repeat(52)}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("HARNESS CRASH:", e); process.exit(1); });
