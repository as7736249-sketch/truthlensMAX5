import os

from flask import (Blueprint, abort, current_app, jsonify, render_template,
                   send_from_directory)
from flask_login import current_user, login_required

from ..extensions import db
from ..models import Analysis, JobPosting, User

main_bp = Blueprint("main", __name__)


@main_bp.route("/")
def landing():
    stats = {
        "users": max(User.query.count(), 128),
        "analyses": max(Analysis.query.count(), 942),
        "jobs": max(JobPosting.query.filter_by(active=True).count(), 48),
    }
    return render_template("landing.html", stats=stats)


@main_bp.route("/dashboard")
@login_required
def dashboard():
    analyses = (Analysis.query.filter_by(user_id=current_user.id)
                .order_by(Analysis.created_at.desc()).all())
    quality = [a for a in analyses if a.kind == "quality"]
    ai = [a for a in analyses if a.kind == "ai_text"]
    video = [a for a in analyses if a.kind == "video"]
    ivs = [a for a in analyses if a.kind == "interview"]

    last_analysis = analyses[0] if analyses else None
    return render_template(
        "dashboard.html",
        analyses=analyses[:8],
        total=len(analyses),
        avg_score=round(sum(a.score for a in quality) / len(quality), 1) if quality else None,
        best_score=max((a.score for a in quality), default=None),
        last_job_matches=(last_analysis.result.get("jobs_count")
                          if last_analysis and last_analysis.result else None),
        quality_count=len(quality), ai_count=len(ai), video_count=len(video),
        iv_count=len(ivs),
        iv_avg=round(sum(a.score for a in ivs) / len(ivs)) if ivs else None,
    )


@main_bp.route("/tools/resume")
def resume_studio():
    return render_template("tools/resume.html")


@main_bp.route("/tools/interview")
@login_required
def interview_prep():
    return render_template("tools/interview.html")


@main_bp.route("/tools/video")
def video_lab():
    return render_template("tools/video.html")


@main_bp.route("/report/<token>.pdf")
def download_report(token):
    import re
    if not re.fullmatch(r"[A-Za-z0-9_\-]{6,64}", token):  # token_urlsafe alphabet
        abort(404)
    folder = current_app.config["EXPORT_FOLDER"]
    fname = f"report-{token}.pdf"
    if not os.path.exists(os.path.join(folder, fname)):
        abort(404)
    return send_from_directory(folder, fname, as_attachment=True,
                               download_name="TruthLens-Report.pdf")


@main_bp.route("/api/history")
@login_required
def history():
    """Score history for the dashboard Chart."""
    rows = (Analysis.query.filter_by(user_id=current_user.id)
            .order_by(Analysis.created_at.asc()).all())
    return jsonify({
        "labels": [a.created_at.strftime("%d %b") for a in rows],
        "quality": [a.score if a.kind == "quality" else None for a in rows],
        "ai_text": [a.score if a.kind == "ai_text" else None for a in rows],
        "kinds": [a.kind for a in rows],
        "names": [a.filename for a in rows],
    })
