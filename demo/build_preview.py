"""Assemble preview.html: a single self-contained file with the whole
interactive demo (CSS + JS engines + UI toolkit + app logic inlined)."""
import pathlib

ROOT = pathlib.Path("/home/user/truthlens")

html = (ROOT / "demo/index.html").read_text()
css = (ROOT / "app/static/css/style.css").read_text()
extract = (ROOT / "demo/assets/extract.js").read_text()
engines = (ROOT / "demo/assets/engines.js").read_text()
main_js = (ROOT / "app/static/js/main.js").read_text()
app_js = (ROOT / "demo/app.js").read_text()

for name, content in [("CSS", css), ("EXTRACT_JS", extract), ("ENGINES", engines),
                      ("MAIN_JS", main_js), ("APP_JS", app_js)]:
    marker = f"/*INLINE_{name}*/"
    assert marker in html, f"marker {marker} missing"
    assert "</script>" not in content if name != "CSS" else "</style>" not in content, name
    html = html.replace(marker, content)

out = ROOT / "preview.html"
out.write_text(html)

# Same build ALSO ships as index.html at the repo root — Vercel's universal
# rule: any repo with a root index.html is served as a static site with ZERO
# configuration (the "NOT_FOUND"-proof layer; vercel.json routes every URL to it).
(ROOT / "index.html").write_text(html)

print(f"✅ preview.html built: {out.stat().st_size/1024:.0f} KB, fully self-contained")
print(f"✅ index.html built at repo root (Vercel zero-config static target)")
