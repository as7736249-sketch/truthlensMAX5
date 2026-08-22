"""Text extraction for PDF / DOCX / TXT resumes with structural metadata
(tables, images, headers/footers) that feeds the ATS-formatting checks."""
import os

ALLOWED_RESUME = {".pdf", ".docx", ".txt"}
ALLOWED_VIDEO = {".mp4", ".mov", ".avi", ".mkv", ".webm"}
ALLOWED_IMAGE = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def _garbage_ratio(text):
    """Ratio of non-printable / replacement characters — high means binary."""
    if not text:
        return 1.0
    sample = text[:60000]
    bad = sum(1 for ch in sample
              if (ord(ch) < 32 and ch not in "\n\t\r") or ch == "\ufffd")
    return bad / len(sample)


def extract_resume(path):
    """Return dict(text=..., meta={...}). Never raises — returns parser info."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".txt":
        with open(path, "r", encoding="utf-8", errors="ignore") as fh:
            result = {"text": fh.read(), "meta": {"parser": "txt", "pages": 1}}
    elif ext == ".docx":
        result = _extract_docx(path)
    elif ext == ".pdf":
        result = _extract_pdf(path)
    else:
        result = {"text": "", "meta": {"parser": "none",
                                       "error": f"Unsupported type {ext}"}}

    # sanity: mislabeled files must never reach the engines as "text"
    if result.get("text"):
        t = result["text"]
        stripped = t.lstrip(" \t\r\n\xef\xbb\xbf")
        if stripped.startswith("%PDF-") or t[:2] == "PK":
            result = {"text": "",
                      "meta": {"parser": result["meta"].get("parser", "unknown"),
                               "error": ("This file is actually a "
                                          + ("PDF" if stripped.startswith("%PDF-") else "DOCX/ZIP")
                                          + " saved with the wrong filename extension — upload it "
                                          "with its real extension (.pdf or .docx) instead of .txt "
                                          "so I can extract the text properly.")}}
        elif _garbage_ratio(t) > 0.03:
            result = {"text": "",
                      "meta": {"parser": result["meta"].get("parser", "unknown"),
                               "error": ("This file contains raw binary code, not resume text. "
                                         "If it's a PDF or DOCX, upload it with its real "
                                         "extension (.pdf/.docx) so I can extract the text.")}}
    return result


def _extract_docx(path):
    try:
        from docx import Document
    except ImportError:
        return {"text": "", "meta": {"parser": "failed",
                                     "error": "python-docx not installed"}}
    doc = Document(path)
    parts = [p.text for p in doc.paragraphs]
    # table cell text too (also counts as an ATS risk signal)
    tables = len(doc.tables)
    for tbl in doc.tables:
        for row in tbl.rows:
            for cell in row.cells:
                if cell.text.strip():
                    parts.append(cell.text)
    images = len(doc.inline_shapes)
    hf_text = ""
    for section in doc.sections:
        for hf in (section.header, section.footer):
            try:
                if hf and not hf.is_linked_to_previous:
                    hf_text += " " + " ".join(p.text for p in hf.paragraphs)
            except Exception:
                pass
    return {
        "text": "\n".join(parts),
        "meta": {
            "parser": "docx",
            "pages": max(1, round(len(" ".join(parts).split()) / 400)),
            "tables": tables,
            "images": images,
            "header_footer_text": hf_text.strip(),
        },
    }


def _extract_pdf(path):
    try:
        from pypdf import PdfReader
    except ImportError:
        return {"text": "", "meta": {"parser": "failed", "error": "pypdf not installed"}}
    try:
        reader = PdfReader(path)
        pages = len(reader.pages)
        chunks = []
        for page in reader.pages:
            chunks.append(page.extract_text() or "")
        text = "\n".join(chunks)
        chars = sum(len(c) for c in chunks)
        return {
            "text": text,
            "meta": {
                "parser": "pdf",
                "pages": pages,
                "chars_per_page": round(chars / max(pages, 1)),
                "scanned_suspect": (chars / max(pages, 1)) < 60,
            },
        }
    except Exception as exc:  # encrypted / malformed pdf
        return {"text": "", "meta": {"parser": "failed", "error": str(exc)}}
