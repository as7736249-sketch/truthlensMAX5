#!/usr/bin/env python3
"""Deployment regression suite — locks in the fixes for the
"Vercel deploy: links dead, upload broken" incident.

Run:  python tests/deploy_check.py          (no server needed)

Covers exactly the three root causes and their fixes:
  1. Vercel has no Python server for this app → static site target exists,
     is freshly built, fully self-contained, and vercel.json routes every
     URL to it.
  2. Flask app needs a real server (Gunicorn) → wsgi.py, render.yaml and
     requirements.txt agree with each other.
  3. Ephemeral filesystems (free-tier hosts) → the app re-creates schema
     AND re-seeds demo users + 27 jobs on a cold start with a brand-new
     empty database.
"""
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PASS, FAIL = 0, 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ✅ {name}")
    else:
        FAIL += 1
        print(f"  ❌ {name}  {detail}")


# ---------------------------------------------------------------- 1. Vercel static
print("\n§1 Vercel static deploy target")
vercel = json.loads((ROOT / "vercel.json").read_text())
check("vercel.json valid JSON", True)
builds = vercel.get("builds", [])
check("vercel.json builds root index.html with @vercel/static",
      any(b.get("src") == "index.html" and "static" in b.get("use", "") for b in builds),
      str(builds))
routes = vercel.get("routes", [])
check("vercel.json catch-all route -> /index.html",
      any(r.get("dest") == "/index.html" for r in routes), str(routes))

site = ROOT / "index.html"
preview = ROOT / "preview.html"
root_index = ROOT / "index.html"
check("root index.html exists (the NOT_FOUND-proof zero-config file)", root_index.exists())
check("root index.html == preview.html (same build)",
      root_index.exists() and root_index.read_bytes() == preview.read_bytes())
check("legacy site/ folder removed (single copy of the app page)",
      not (ROOT / "site").exists())
html = site.read_text() if site.exists() else ""
check("no un-inlined /*INLINE_ markers", "/*INLINE_" not in html)
for hook, label in [('id="langSelect"', "translator dropdown"),
                    ('id="chat-mic"', "voice messenger mic"),
                    ("data-target=\"btnCheck\"", "feature-hub buttons"),
                    ("ENG.", "JS engines inlined"),
                    ("flash-pulse", "flash styles inlined")]:
    check(f"site contains {label}", hook in html)
size_kb = site.stat().st_size / 1024 if site.exists() else 0
check(f"site is a single self-contained file ({size_kb:.0f} KB, no local refs)",
      size_kb > 200 and not re.search(r'(?:src|href)="(?!https?:|data:|#|mailto)[^"]+"', html))


# ------------------------------------------- 2. Gunicorn host config consistency
print("\n§2 Full-app host (Render blueprint) consistency")
wsgi_py = ROOT / "wsgi.py"
check("wsgi.py exposes `app` from the factory",
      wsgi_py.exists() and "create_app" in wsgi_py.read_text())
render = (ROOT / "render.yaml").read_text()
check("render.yaml starts gunicorn wsgi:app with $PORT binding",
      "gunicorn wsgi:app" in render and "$PORT" in render)
check("render.yaml installs requirements.txt",
      "pip install -r requirements.txt" in render)
check("render.yaml generates SECRET_KEY", "generateValue: true" in render)
reqs = (ROOT / "requirements.txt").read_text()
check("requirements.txt includes gunicorn", re.search(r"^gunicorn", reqs, re.M) is not None)
check("requirements.txt uses opencv-python-headless (server-safe)",
      "opencv-python-headless" in reqs)
check("requirements.txt does NOT pin GUI opencv-python (would bloat/break servers)",
      re.search(r"^opencv-python>=", reqs, re.M) is None)


# ------------------------------------------------- 3. Cold-start auto-seed proof
print("\n§3 Cold-start bootstrap on an empty database (ephemeral-host proof)")
tmp_db = Path(tempfile.mkdtemp()) / "cold.db"
env = dict(os.environ, DATABASE_URL=f"sqlite:///{tmp_db}")
probe = (
    "from app import create_app\n"
    "a = create_app()\n"
    "with a.app_context():\n"
    "    from app.models import User, JobPosting\n"
    "    print('USERS', User.query.count())\n"
    "    print('JOBS', JobPosting.query.count())\n"
    "    from werkzeug.security import check_password_hash\n"
    "    u = User.query.filter_by(email='demo@truthlens.ai').first()\n"
    "    print('DEMO_LOGIN_OK', bool(u and u.check_password('Demo@12345')))\n"
)
proc = subprocess.run([sys.executable, "-c", probe], cwd=ROOT, env=env,
                      capture_output=True, text=True, timeout=120)
out = proc.stdout + proc.stderr
check("fresh-DB boot succeeds (no exceptions on cold start)",
      proc.returncode == 0 and "Traceback" not in out, out[-400:])
check("auto-seeded admin+demo users", "USERS 2" in out, out[-200:])
check("auto-seeded 27 job postings", "JOBS 27" in out, out[-200:])
check("seeded demo password works (login functional after reboot)",
      "DEMO_LOGIN_OK True" in out, out[-200:])
shutil.rmtree(tmp_db.parent, ignore_errors=True)
init_src = (ROOT / "app" / "__init__.py").read_text()
check("auto-seed handles multi-worker race (IntegrityError → rollback + confirm)",
      "IntegrityError" in init_src and "raced another worker" in init_src)


# -------------------------------------------- 4. Static serving behaves like Vercel
print("\n§4 Static serving smoke test (what Vercel will serve)")
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):  # silence
        pass

handler = partial(Quiet, directory=str(ROOT))
with socketserver.TCPServer(("127.0.0.1", 0), handler) as httpd:
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    body = urllib.request.urlopen(f"http://127.0.0.1:{port}/index.html",
                                  timeout=10).read().decode()
    check("GET /index.html → 200 and serves the app", "<title>TruthLens" in body)
    ok_root = urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=10)
    check("GET / → 200 (directory index works, as on Vercel)", ok_root.status == 200)
    httpd.shutdown()


print(f"\n{'='*60}\nDEPLOY CHECK: {PASS} passed, {FAIL} failed\n{'='*60}")
sys.exit(1 if FAIL else 0)
