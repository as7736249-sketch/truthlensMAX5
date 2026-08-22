# Test suites

Seven independent suites — all passing as of the last verification run.

| Suite | Command | Needs |
|---|---|---|
| End-to-end API battery | `python tests/full_test.py` (server running) | `pip install -r requirements.txt requests`, `python seed.py`, `python run.py` |
| **Server-page click-through** (real rendered page, real network, clicks every engine) | `cd tests && npm install jsdom && node server_page_test.js` (server running) | node + npm |
| JS ↔ Python engine parity | `python tests/engine_parity.py` | node on PATH |
| preview.html click-through | `cd tests && npm install jsdom && node demo_test.js` | node + npm |
| **UI upload flow** (real file picker → subset-font PDF → clicks EVERY engine; raw-paste trap must not kill the studio) | `cd tests && npm install jsdom && node ui_upload_test.js` | node + npm |
| **Deploy regression** (Vercel/Render config, site bundle, cold-start auto-seed) | `python tests/deploy_check.py` (run `python demo/build_preview.py` first) | — |
| **Extraction hardening** (subset-font PDFs: hex glyphs + ToUnicode CMap, glyph-byte literals, DOCX, honest failure paths) | `node tests/extract_hardened_test.js` | node ≥ 18 |

`server_page_test.js` exists because of a real incident: API tests passed while
buttons on the live page were dead (an async-handler bug invisible to API-only
testing). It boots the actual served page in a browser-faithful DOM — cookies,
session, canvas stubbed — and clicks **every** engine button.

`deploy_check.py` exists because of the Vercel incident: the stateful Flask app
was deployed to a serverless platform and every backend round-trip failed. It
locks the fix in three ways: (1) the Vercel static target (root `index.html` +
routing in `vercel.json`) is present, fresh and fully self-contained; (2)
`wsgi.py` / `render.yaml` / `requirements.txt` agree on a Gunicorn boot;
(3) a subprocess boots the app against a brand-new empty database and proves
it auto-seeds the demo logins and 27 jobs — the behavior that makes
ephemeral-filesystem hosts safe. It also greps for the multi-worker seed race
guard (two Gunicorn workers hitting an empty DB simultaneously).

`extract_hardened_test.js` exists because builder-made PDFs (Canva / Chrome /
ReportLab subset fonts) uploaded to the in-browser studio produced "Almost no
readable text" while the same files extracted fine server-side. It reproduces
all three failure classes against real fixtures: false `stream` matches inside
embedded-font binaries ("Bitstream…" name table), hex glyph strings without a
literal-text layer, and glyph-code bytes inside literal strings — all decoded
through the font's ToUnicode CMap now.

The jsdom suites install their own `node_modules` locally inside `tests/`
(gitignored; not required to run the app itself).
