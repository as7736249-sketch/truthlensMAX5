import json
import os
import re
import uuid

from flask import (Blueprint, abort, current_app, jsonify, request, session,
                   send_from_directory)
from flask_login import current_user
from werkzeug.utils import secure_filename

from ..extensions import db
from ..models import Analysis, ChatMessage, JobPosting, Upload
from ..services import career_match, chatbot, interview, jd_match, reports, \
    resume_ai, resume_checker, resume_fixer, video_detect
from ..services.extract import ALLOWED_IMAGE, ALLOWED_RESUME, ALLOWED_VIDEO, extract_resume

api_bp = Blueprint("api", __name__)


def _sid():
    if "sid" not in session:
        session["sid"] = uuid.uuid4().hex
    return session["sid"]


def _err(msg, code=400):
    return jsonify({"ok": False, "error": msg}), code


def _owned_upload(token):
    up = Upload.query.filter_by(token=token).first()
    if not up:
        return None
    if up.user_id and current_user.is_authenticated and up.user_id != current_user.id:
        pass  # owner viewing own upload
    if up.user_id and (not current_user.is_authenticated or
                       up.user_id != current_user.id):
        return None
    if not up.user_id and up.session_id != session.get("sid"):
        return None
    return up


def _save_analysis(kind, filename, score, result):
    if current_user.is_authenticated:
        a = Analysis(user_id=current_user.id, kind=kind, filename=filename,
                     score=score, result_json=json.dumps(result))
        db.session.add(a)
        db.session.commit()
        return a.id
    return None


# --------------------------------------------------------------------- upload
@api_bp.route("/upload", methods=["POST"])
def upload():
    f = request.files.get("file")
    kind = request.form.get("kind", "resume")
    if not f or not f.filename:
        return _err("No file attached.")

    ext = os.path.splitext(f.filename)[1].lower()
    if kind in ("video", "image") or ext in ALLOWED_VIDEO or ext in ALLOWED_IMAGE:
        media = "image" if ext in ALLOWED_IMAGE else "video"
        if ext not in ALLOWED_VIDEO and ext not in ALLOWED_IMAGE:
            return _err("Unsupported media type. Use mp4/mov/avi/mkv/webm (video) "
                        "or jpg/jpeg/png/webp/bmp (photo).")
        fname = f"{uuid.uuid4().hex}{ext}"
        path = os.path.join(current_app.config["UPLOAD_FOLDER"], fname)
        f.save(path)
        task_id = video_detect.start_task(path, f.filename, media=media)
        return jsonify({"ok": True, "kind": media, "task_id": task_id,
                        "filename": f.filename})

    if ext not in ALLOWED_RESUME:
        return _err("Unsupported resume type - use PDF, DOCX or TXT.")
    fname = f"{uuid.uuid4().hex}{ext}"
    path = os.path.join(current_app.config["UPLOAD_FOLDER"], fname)
    f.save(path)

    extracted = extract_resume(path)
    text = extracted["text"].strip()
    if len(text) < 40:
        try:
            os.remove(path)
        except OSError:
            pass
        # surface the specific reason when the extractor diagnosed one
        # (mislabeled extension, raw binary, encrypted PDF, ...)
        specific = (extracted.get("meta") or {}).get("error")
        return _err(specific or ("Couldn't extract readable text from that file. "
                                 "If it's a scanned PDF, export a text-based "
                                 "PDF/DOCX instead."))

    token = uuid.uuid4().hex[:24]
    up = Upload(token=token, filename=f.filename, path=path, text=text,
                meta_json=json.dumps(extracted["meta"]),
                user_id=current_user.id if current_user.is_authenticated else None,
                session_id=None if current_user.is_authenticated else _sid())
    db.session.add(up)
    db.session.commit()
    return jsonify({
        "ok": True, "kind": "resume", "upload_id": token, "filename": f.filename,
        "word_count": len(text.split()), "preview": " ".join(text.split())[:220],
        "meta": extracted["meta"],
    })


# ------------------------------------------------------------------- quality
@api_bp.route("/resume/check", methods=["POST"])
def resume_check():
    """Accepts either an upload token (upload_id) or raw pasted text ({text})."""
    body = request.json or {}
    up = _owned_upload(body.get("upload_id", ""))
    text = (body.get("text") or "").strip() if not up else ""
    if not up and len(text) < 40:
        return _err("No resume to check — upload a file first, or paste at least ~40 characters of text.", 404)
    result = resume_checker.check(up.text, up.meta) if up else resume_checker.check(text, {})
    if not result.get("ok"):
        return _err(result.get("error", "Check failed."))
    if up:
        _save_analysis("quality", up.filename, result["score"],
                       {"categories": {k: v["score"] for k, v in result["categories"].items()},
                        "stats": result["stats"]})
    return jsonify(result)


# ------------------------------------------------------------------ ai-detect
@api_bp.route("/resume/ai", methods=["POST"])
def resume_ai_scan():
    """Accepts either an upload token (upload_id) or raw pasted text ({text})."""
    body = request.json or {}
    up = _owned_upload(body.get("upload_id", ""))
    text = (body.get("text") or "").strip() if not up else ""
    if not up and len(text) < 40:
        return _err("No text to scan — upload a file first, or paste at least ~40 characters.", 404)
    result = resume_ai.analyze(up.text if up else text)
    if not result.get("ok"):
        return _err(result.get("error", "Analysis failed."))
    if up:
        _save_analysis("ai_text", up.filename, result["ai_probability"],
                       {"band": result["band"], "stats": result["stats"]})
    return jsonify(result)


# ---------------------------------------------------------------------- fixer
@api_bp.route("/resume/fix", methods=["POST"])
def resume_fix():
    up = _owned_upload((request.json or {}).get("upload_id", ""))
    if not up:
        return _err("Unknown upload. Please upload the file again.", 404)
    result = resume_fixer.fix_resume(up.text, current_app.config["EXPORT_FOLDER"],
                                     os.path.splitext(up.filename)[0])
    # before → after resume-score delta (the corrected text re-scored)
    before = resume_checker.check(up.text, up.meta)
    after = resume_checker.check(result.get("corrected_text_full") or up.text, {}) \
        if result.get("corrected_text_full") else None
    if before.get("ok"):
        result["score_before"] = {"score": before["score"], "grade": before["grade"]}
    if after and after.get("ok"):
        result["score_after"] = {"score": after["score"], "grade": after["grade"]}
    # the full corrected text stays on the wire — the fixer panel is EDITABLE
    # (user tweaks it, copies it, re-scores their own edits)
    full = result.pop("corrected_text_full", None)
    if full:
        result["corrected_text"] = full
    return jsonify(result)


@api_bp.route("/download/<token>.<fmt>")
def download_fixed(token, fmt):
    if fmt not in ("docx", "pdf") or not re.fullmatch(r"[A-Za-z0-9_\-]{6,40}", token):
        abort(404)
    folder = current_app.config["EXPORT_FOLDER"]
    fname = f"{token}.{fmt}"
    if not os.path.exists(os.path.join(folder, fname)):
        abort(404)
    return send_from_directory(folder, fname, as_attachment=True,
                               download_name=f"TruthLens-Fixed-Resume.{fmt}")


@api_bp.route("/resume/heatmap", methods=["POST"])
def resume_heatmap():
    """Sentence Heatmap + Humanizer — accepts upload_id or raw text."""
    from ..services import sentence_lab
    body = request.json or {}
    up = _owned_upload(body.get("upload_id", ""))
    text = (body.get("text") or "").strip() if not up else ""
    if not up and len(text) < 40:
        return _err("Paste more text (40+ words) — or upload a resume first — to build a sentence heatmap.", 404)
    result = sentence_lab.analyze_heatmap(up.text if up else text)
    if not result.get("ok"):
        return _err(result.get("error", "Heatmap failed."))
    return jsonify(result)


@api_bp.route("/resume/coverletter", methods=["POST"])
def resume_coverletter():
    """Cover Letter Generator — accepts upload_id or raw text, plus optional
    jd / name / company / role overrides. Never invents facts."""
    from ..services import cover_letter
    body = request.json or {}
    up = _owned_upload(body.get("upload_id", ""))
    text = (body.get("text") or "").strip() if not up else ""
    if not up and len(text) < 40:
        return _err("Paste more text (40+ words) — or upload a resume first — to generate a cover letter.", 404)
    result = cover_letter.generate(
        up.text if up else text,
        jd_text=(body.get("jd") or "").strip(),
        name=(body.get("name") or "").strip(),
        company=(body.get("company") or "").strip(),
        role=(body.get("role") or "").strip())
    if not result.get("ok"):
        return _err(result.get("error", "Could not build a letter."))
    return jsonify(result)


@api_bp.route("/resume/ats", methods=["POST"])
def resume_ats():
    """ATS Templates — parse the resume, re-render into an ATS-safe layout,
    self-verify machine-parseability, export DOCX + PDF."""
    from ..services import ats_templates
    body = request.json or {}
    up = _owned_upload(body.get("upload_id", ""))
    text = (body.get("text") or "").strip() if not up else ""
    if not up and len(text) < 40:
        return _err("Paste more text (40+ words) — or upload a resume first — to apply an ATS template.", 404)
    result = ats_templates.build(up.text if up else text,
                                 (body.get("template") or "classic").strip(),
                                 export_folder=current_app.config["EXPORT_FOLDER"])
    if not result.get("ok"):
        return _err(result.get("error", "Template build failed."))
    return jsonify(result)


# --------------------------------------------------------------------- career
@api_bp.route("/status")
def ai_status():
    """Transparent AI-engine status: what powers results, and whether any API
    key is present. TruthLens engines are local heuristics — no key is needed,
    and we say so plainly instead of implying a missing one."""
    import os as _os
    key = (_os.environ.get("TRUTHLENS_AI_KEY") or "").strip()
    return jsonify({
        "ok": True,
        "engine_mode": "local-heuristics",
        "key_present": bool(key),
        "key_note": ("A TRUTHLENS_AI_KEY environment variable IS set — but every engine still "
                     "runs locally; results do not depend on it."
                     if key else
                     "No API key set — and none is needed. Every engine (resume, media, chat) "
                     "runs locally on this server. Nothing is missing."),
        "engines_online": ["quality-check", "ai-detector", "auto-regenerate", "careers-jobs",
                           "jd-match", "heatmap", "cover-letter", "ats-templates",
                           "media-lab", "interview-prep", "lens-chat"],
    })


@api_bp.route("/careers", methods=["POST"])
def careers():
    up = _owned_upload((request.json or {}).get("upload_id", ""))
    if not up:
        return _err("Unknown upload. Please upload the file again.", 404)
    match = career_match.match_fields(up.text)
    jobs = career_match.recommend_jobs(up.text, match["top_fields"],
                                       JobPosting.query.filter_by(active=True).all())
    return jsonify({"ok": True, **match, "jobs": jobs})


# ------------------------------------------------------------------- video api
@api_bp.route("/video/<task_id>")
def video_status(task_id):
    task = video_detect.get_task(task_id)
    if not task:
        return _err("Unknown or expired task. Upload again.", 404)
    if current_user.is_authenticated and task.get("status") == "done" and \
            task.get("result") and not task.get("saved"):
        _save_analysis(task.get("media", "video"), task.get("filename", "media"),
                       task["result"]["ai_probability"],
                       {"band": task["result"]["band"],
                        "stats": task["result"]["stats"]})
        task["saved"] = True
    return jsonify({"ok": True, **task})


# ----------------------------------------------------------------------- chat
@api_bp.route("/chat", methods=["POST"])
def chat():
    message = (request.json or {}).get("message", "").strip()
    if not message:
        return _err("Empty message.")
    if len(message) > 2000:
        return _err("Message too long (2000 chars max).")

    sid = _sid()
    history = []
    q = (ChatMessage.query.filter_by(session_id=sid)
         if not current_user.is_authenticated
         else ChatMessage.query.filter_by(user_id=current_user.id))
    history = [{"role": m.role, "content": m.content}
               for m in q.order_by(ChatMessage.created_at.desc()).limit(8).all()][::-1]

    user_ctx = {}
    if current_user.is_authenticated:
        last = (Analysis.query.filter_by(user_id=current_user.id, kind="quality")
                .order_by(Analysis.created_at.desc()).first())
        user_ctx = {"name": current_user.name,
                    "last_score": last.score if last else None}

    out = chatbot.reply(message, history=history, user_context=user_ctx,
                        app_config=current_app.config)

    db.session.add(ChatMessage(user_id=current_user.id if current_user.is_authenticated else None,
                               session_id=sid, role="user", content=message))
    db.session.add(ChatMessage(user_id=current_user.id if current_user.is_authenticated else None,
                               session_id=sid, role="assistant", content=out["reply"]))
    db.session.commit()
    return jsonify({"ok": True, **out})


@api_bp.route("/chat/history")
def chat_history():
    q = (ChatMessage.query.filter_by(session_id=session.get("sid"))
         if not current_user.is_authenticated
         else ChatMessage.query.filter_by(user_id=current_user.id))
    msgs = [{"role": m.role, "content": m.content}
            for m in q.order_by(ChatMessage.created_at.asc()).limit(30).all()]
    return jsonify({"ok": True, "messages": msgs})


# ---------------------------------------------------------------- pdf report
@api_bp.route("/report", methods=["POST"])
def make_report():
    data = request.json or {}
    up = _owned_upload(data.get("upload_id", ""))
    if not up:
        return _err("Unknown upload. Please upload the file again.", 404)
    quality = resume_checker.check(up.text, up.meta)
    ai = resume_ai.analyze(up.text)
    match = career_match.match_fields(up.text)
    label = current_user.name if current_user.is_authenticated else "Guest user"
    token, _ = reports.build_report(
        current_app.config["EXPORT_FOLDER"], label,
        quality=quality if quality.get("ok") else None,
        ai=ai if ai.get("ok") else None, careers=match, filename=up.filename)
    return jsonify({"ok": True, "url": f"/report/{token}.pdf"})


# ---------------------------------------------------------------- interview
@api_bp.route("/interview/fields")
def interview_fields():
    return jsonify({"ok": True, "fields": list(interview.FIELD_QUESTIONS.keys())})


@api_bp.route("/interview/questions", methods=["POST"])
def interview_questions():
    data = request.json or {}
    if data.get("upload_id"):
        up = _owned_upload(data["upload_id"])
        if not up:
            return _err("Unknown upload. Please upload the file again.", 404)
        text = up.text
    else:
        text = (data.get("text") or "").strip()
    role = (data.get("role") or "").strip() or None
    out = interview.generate_questions(text, role=role, count=12)
    if not out.get("ok"):
        return _err(out["error"])
    return jsonify(out)


@api_bp.route("/interview/score", methods=["POST"])
def interview_score():
    data = request.json or {}
    res = interview.score_answer(data.get("question", ""), data.get("answer", ""),
                                 role_skills=data.get("skills") or [],
                                 category=data.get("category", ""),
                                 duration_sec=data.get("duration_sec"))
    if not res.get("ok"):
        return _err(res["error"])
    if current_user.is_authenticated:
        try:
            db.session.add(Analysis(
                user_id=current_user.id, kind="interview",
                filename=(data.get("question", "") or "")[:120],
                score=res["score"],
                result_json=json.dumps({"band": res["band"], "parts": res["parts"],
                                        "words": res["words"]})))
            db.session.commit()
        except Exception:
            db.session.rollback()
    return jsonify(res)


# ------------------------------------------------------------- job matching
@api_bp.route("/jd/match", methods=["POST"])
def jd_match_route():
    data = request.json or {}
    jd_text = (data.get("jd") or "").strip()
    if data.get("upload_id"):
        up = _owned_upload(data["upload_id"])
        if not up:
            return _err("Unknown upload. Please upload the file again.", 404)
        text = up.text
    else:
        text = (data.get("text") or "").strip()
    out = jd_match.match(text, jd_text)
    if not out.get("ok"):
        return _err(out["error"])
    if current_user.is_authenticated:
        try:
            db.session.add(Analysis(
                user_id=current_user.id, kind="jd_match",
                filename=(jd_text.splitlines() or ["job post"])[0][:120],
                score=out["score"],
                result_json=json.dumps({"band": out["band"],
                                        "matched": len(out["matched_skills"]),
                                        "missing": len(out["missing_skills"])})))
            db.session.commit()
        except Exception:
            db.session.rollback()
    return jsonify(out)
